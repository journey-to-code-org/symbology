//! Byte layouts for callers on the other side of a WebAssembly or C boundary.
//!
//! [`matrix`] takes the bytes to encode. Its result is `KQRM`, version
//! u16 = 1, reserved u16 = 0, the side length u32, then one byte per module
//! in row-major order (1 dark, 0 light), with no quiet zone: whoever draws it
//! adds the margin. Integers are little-endian.
//!
//! `read_frame` (with the `decode` feature) takes `width:u32`, `height:u32`,
//! then `width * height` bytes of 8-bit luma, row-major. Its result is the
//! decoded payload bytes.
//!
//! The layouts are the ones Kin's `kin_qr_encode` and `kin_qr_decode` exports
//! use, so a matrix from here draws with Kin's `<kin-qr>` unchanged.

use super::{
    design::{self, Logo, LogoShape, Options},
    ec::Level,
    encode, QrError,
};

const MATRIX_MAGIC: &[u8; 4] = b"KQRM";
const MATRIX_VERSION: u16 = 1;
/// Bytes before the modules in a matrix: magic, version, reserved, side.
pub const MATRIX_HEADER_BYTES: usize = 12;

/// Bytes of design options before the payload in [`styled`]'s input.
pub const DESIGN_OPTIONS_BYTES: usize = 16;
const STYLED_MAGIC: &[u8; 4] = b"KQRS";
const STYLED_VERSION: u16 = 1;
/// Bytes before the modules in a styled matrix.
pub const STYLED_HEADER_BYTES: usize = 32;
/// "Choose for me" in a one-byte option.
const AUTO: u8 = 0xFF;

/// Builds a styled symbol (`design.rs`) from options and payload.
///
/// Input: 16 bytes of options, then the payload.
///
/// | Offset | Type | Option |
/// | --- | --- | --- |
/// | 0 | u8 | level: 0 L, 1 M, 2 Q, 3 H, 255 strongest that fits |
/// | 1 | u8 | smallest version (1–10) |
/// | 2 | u8 | largest version (1–10) |
/// | 3 | u8 | mask 0–7, 255 lowest penalty |
/// | 4 | u8 | logo: 0 none, 1 square, 2 circle |
/// | 5 | u8 | reserved, 0 |
/// | 6 | u16 | logo width, thousandths of the symbol side |
/// | 8 | u16 | logo height, thousandths |
/// | 10 | u16 | logo padding, hundredths of a module |
/// | 12 | u16 | safety share, thousandths (1–1000) |
/// | 14 | u16 | reserved, 0 |
///
/// Output: `KQRS`, format u16 = 1, then level, version, mask (u8 each), a
/// reserved byte and u16; the side u32 (offset 12); the budget: blocks,
/// check codewords per block, allowed spoiled codewords per block (u8
/// each), a reserved byte, covered modules u32, and spoiled codewords for up
/// to eight blocks (u8 each); then one byte per module, row-major: bit 0
/// dark, bits 1–4 the [`design::Role`], bit 5 covered by the logo.
pub fn styled(input: &[u8]) -> Result<Vec<u8>, QrError> {
    if input.len() < DESIGN_OPTIONS_BYTES {
        return Err(QrError::InvalidOptions);
    }
    let (head, data) = input.split_at(DESIGN_OPTIONS_BYTES);
    let u16_at = |offset: usize| u16::from_le_bytes([head[offset], head[offset + 1]]);
    let level = match head[0] {
        AUTO => None,
        number => Some(Level::from_number(number).ok_or(QrError::InvalidOptions)?),
    };
    let shape = match head[4] {
        0 => None,
        1 => Some(LogoShape::Square),
        2 => Some(LogoShape::Circle),
        _ => return Err(QrError::InvalidOptions),
    };
    let options = Options {
        level,
        min_version: usize::from(head[1]),
        max_version: usize::from(head[2]),
        mask: (head[3] != AUTO).then_some(head[3]),
        logo: shape.map(|shape| Logo {
            shape,
            width: f64::from(u16_at(6)) / 1000.0,
            height: f64::from(u16_at(8)) / 1000.0,
            padding: f64::from(u16_at(10)) / 100.0,
        }),
        safety: f64::from(u16_at(12)) / 1000.0,
    };
    let symbol = design::design(data, &options)?;
    let budget = symbol.budget;
    let mut bytes = Vec::with_capacity(STYLED_HEADER_BYTES + symbol.size * symbol.size);
    bytes.extend_from_slice(STYLED_MAGIC);
    bytes.extend_from_slice(&STYLED_VERSION.to_le_bytes());
    bytes.extend_from_slice(&[symbol.level.number(), symbol.version as u8, symbol.mask, 0]);
    bytes.extend_from_slice(&0u16.to_le_bytes());
    bytes.extend_from_slice(&(symbol.size as u32).to_le_bytes());
    bytes.extend_from_slice(&[
        budget.blocks as u8,
        budget.check as u8,
        budget.allowed as u8,
        0,
    ]);
    bytes.extend_from_slice(&(budget.covered_modules as u32).to_le_bytes());
    for &damaged in &budget.damaged {
        bytes.push(damaged as u8);
    }
    for ((&dark, &role), &covered) in symbol
        .modules()
        .iter()
        .zip(symbol.role_map())
        .zip(symbol.covered_map())
    {
        bytes.push(dark | ((role as u8) << 1) | (u8::from(covered) << 5));
    }
    Ok(bytes)
}

/// Encodes `data` as a KQRM matrix.
pub fn matrix(data: &[u8]) -> Result<Vec<u8>, QrError> {
    let code = encode(data)?;
    // A version 10 symbol is 57 modules a side, so the side always fits.
    let side = code.size as u32;
    let mut bytes = Vec::with_capacity(MATRIX_HEADER_BYTES + code.modules().len());
    bytes.extend_from_slice(MATRIX_MAGIC);
    bytes.extend_from_slice(&MATRIX_VERSION.to_le_bytes());
    bytes.extend_from_slice(&0u16.to_le_bytes());
    bytes.extend_from_slice(&side.to_le_bytes());
    bytes.extend_from_slice(code.modules());
    Ok(bytes)
}

#[cfg(feature = "decode")]
pub use frames::{read_frame, release_scratch};

#[cfg(feature = "decode")]
mod frames {
    use std::sync::{Mutex, MutexGuard};

    use crate::decode::{self, Scratch};
    use crate::{Frame, QrError};

    const FRAME_HEADER_BYTES: usize = 8;

    /// Reads the payload out of a grayscale frame.
    pub fn read_frame(input: &[u8]) -> Result<Vec<u8>, QrError> {
        if input.len() < FRAME_HEADER_BYTES {
            return Err(QrError::BadFrame);
        }
        let width = u32::from_le_bytes([input[0], input[1], input[2], input[3]]) as usize;
        let height = u32::from_le_bytes([input[4], input[5], input[6], input[7]]) as usize;
        let luma = &input[FRAME_HEADER_BYTES..];
        let pixels = width.checked_mul(height).ok_or(QrError::BadFrame)?;
        if width == 0 || height == 0 || pixels != luma.len() {
            return Err(QrError::BadFrame);
        }
        let mut scratch = lock_scratch();
        decode::decode_in(
            &Frame {
                width,
                height,
                luma,
            },
            &mut scratch,
        )
    }

    /// The decoder's working memory, kept between frames so the camera path
    /// does not allocate per frame. One WASM instance is single-threaded; the
    /// lock is for native builds, which run threads.
    static SCRATCH: Mutex<Scratch> = Mutex::new(Scratch::new());

    fn lock_scratch() -> MutexGuard<'static, Scratch> {
        SCRATCH
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Drops the decoder's retained working memory.
    pub fn release_scratch() {
        *lock_scratch() = Scratch::new();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::encode::MAX_BYTES;

    #[test]
    fn matrix_has_header_and_one_byte_per_module() {
        let bytes = matrix(b"kin://invite/abc").unwrap();
        assert_eq!(&bytes[0..4], MATRIX_MAGIC);
        let side = u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
        // 16 bytes need version 2 at level M (version 1 holds 14): side 25.
        assert_eq!(side, 25);
        assert_eq!(bytes.len(), MATRIX_HEADER_BYTES + side * side);
        assert!(bytes[MATRIX_HEADER_BYTES..]
            .iter()
            .all(|&module| module <= 1));
    }

    #[test]
    fn rejects_empty_and_oversized_data() {
        assert_eq!(matrix(b""), Err(QrError::Empty));
        let long = vec![b'a'; MAX_BYTES + 1];
        assert_eq!(matrix(&long), Err(QrError::TooLong));
    }

    fn options(level: u8, logo: u8, fraction: u16, safety: u16) -> Vec<u8> {
        let mut head = vec![level, 1, 10, AUTO, logo, 0];
        for value in [fraction, fraction, 50, safety, 0] {
            head.extend_from_slice(&value.to_le_bytes());
        }
        head
    }

    #[test]
    fn styled_layout_carries_level_roles_and_the_logo() {
        let url = b"https://journey-to-code.org/cards/jane";
        let mut input = options(AUTO, 2, 220, 500);
        input.extend_from_slice(url);
        let bytes = styled(&input).unwrap();
        assert_eq!(&bytes[0..4], STYLED_MAGIC);
        assert_eq!(bytes[6], Level::H.number());
        let side = u32::from_le_bytes(bytes[12..16].try_into().unwrap()) as usize;
        assert_eq!(side, 17 + 4 * usize::from(bytes[7]));
        assert_eq!(bytes.len(), STYLED_HEADER_BYTES + side * side);
        let modules = &bytes[STYLED_HEADER_BYTES..];
        let covered = modules.iter().filter(|&&m| m & 0x20 != 0).count();
        assert_eq!(
            covered as u32,
            u32::from_le_bytes(bytes[20..24].try_into().unwrap())
        );
        assert!(covered > 0);
        assert_eq!((modules[0] >> 1) & 0x0F, design::Role::Finder as u8);
        let blocks = usize::from(bytes[16]);
        assert!(bytes[24..24 + blocks].iter().all(|&d| d <= bytes[18]));
    }

    #[test]
    fn styled_level_m_without_a_logo_is_the_plain_matrix() {
        let text = b"kin://invite/abc";
        let mut input = options(1, 0, 0, 500);
        input.extend_from_slice(text);
        let styled = styled(&input).unwrap();
        let plain = matrix(text).unwrap();
        let dark: Vec<u8> = styled[STYLED_HEADER_BYTES..]
            .iter()
            .map(|m| m & 1)
            .collect();
        assert_eq!(dark, &plain[MATRIX_HEADER_BYTES..]);
    }

    #[test]
    fn styled_options_are_validated() {
        assert_eq!(styled(&[0; 4]), Err(QrError::InvalidOptions));
        for bad in [
            options(4, 0, 0, 500),
            options(AUTO, 3, 200, 500),
            options(AUTO, 2, 900, 500),
            options(AUTO, 0, 0, 0),
            options(AUTO, 0, 0, 1001),
        ] {
            let mut input = bad;
            input.extend_from_slice(b"https://x.y");
            assert_eq!(styled(&input), Err(QrError::InvalidOptions));
        }
        assert_eq!(styled(&options(AUTO, 0, 0, 500)), Err(QrError::Empty));
        let mut big = options(AUTO, 2, 600, 500);
        big.extend_from_slice(b"https://journey-to-code.org/cards/jane");
        assert_eq!(styled(&big), Err(QrError::LogoTooLarge));
    }

    #[cfg(feature = "decode")]
    mod frames {
        use super::super::*;

        /// What a frame with nothing readable in it comes back as.
        fn nothing_readable(result: Result<Vec<u8>, QrError>) -> bool {
            matches!(
                result,
                Err(QrError::NotFound
                    | QrError::Unsupported
                    | QrError::Uncorrectable
                    | QrError::Malformed)
            )
        }

        fn frame_bytes(width: u32, height: u32, luma: &[u8]) -> Vec<u8> {
            let mut bytes = Vec::new();
            bytes.extend_from_slice(&width.to_le_bytes());
            bytes.extend_from_slice(&height.to_le_bytes());
            bytes.extend_from_slice(luma);
            bytes
        }

        #[test]
        fn round_trips_through_the_frame_layout() {
            let text = b"kin://sign-in/0123456789abcdef#secret";
            let matrix = matrix(text).unwrap();
            let side = u32::from_le_bytes(matrix[8..12].try_into().unwrap());
            // Draw 4 px per module with a 4-module quiet zone, as a browser does.
            let scale = 4usize;
            let margin = 4usize;
            let pixels = (side as usize + 2 * margin) * scale;
            let mut luma = vec![255u8; pixels * pixels];
            for row in 0..side as usize {
                for column in 0..side as usize {
                    if matrix[MATRIX_HEADER_BYTES + row * side as usize + column] == 1 {
                        for dy in 0..scale {
                            for dx in 0..scale {
                                let y = (row + margin) * scale + dy;
                                let x = (column + margin) * scale + dx;
                                luma[y * pixels + x] = 0;
                            }
                        }
                    }
                }
            }
            let frame = frame_bytes(pixels as u32, pixels as u32, &luma);
            assert_eq!(read_frame(&frame).unwrap(), text);
        }

        #[test]
        fn rejects_frames_whose_size_disagrees_with_their_pixels() {
            assert_eq!(read_frame(&[0; 4]), Err(QrError::BadFrame));
            let short = frame_bytes(4, 4, &[0; 15]);
            assert_eq!(read_frame(&short), Err(QrError::BadFrame));
            let empty = frame_bytes(0, 4, &[]);
            assert_eq!(read_frame(&empty), Err(QrError::BadFrame));
        }

        #[test]
        fn oversized_frames_report_the_size_limit() {
            // One pixel past the 720p pixel budget, and a width past 1280.
            let wide = frame_bytes(1281, 1, &[255; 1281]);
            assert_eq!(read_frame(&wide), Err(QrError::FrameTooLarge));
            let large = frame_bytes(1280, 721, &vec![255; 1280 * 721]);
            assert_eq!(read_frame(&large), Err(QrError::FrameTooLarge));
        }

        #[test]
        fn a_frame_at_the_720p_limit_is_read_not_refused() {
            let blank = frame_bytes(1280, 720, &vec![255; 1280 * 720]);
            assert!(nothing_readable(read_frame(&blank)));
        }

        #[test]
        fn reports_a_frame_without_a_symbol_as_not_found() {
            let blank = frame_bytes(64, 64, &[255; 64 * 64]);
            assert!(nothing_readable(read_frame(&blank)));
        }

        #[test]
        fn scratch_can_be_released_between_frames() {
            let blank = frame_bytes(64, 64, &[255; 64 * 64]);
            assert!(nothing_readable(read_frame(&blank)));
            release_scratch();
            assert!(nothing_readable(read_frame(&blank)));
        }
    }
}
