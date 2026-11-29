//! Styled symbols: any error-correction level, a bounded version range, and
//! room for a logo in the middle that provably leaves the symbol readable.
//!
//! A logo hides modules. A hidden module may read either way, and a wrong
//! module spoils the whole codeword it belongs to. Reed–Solomon corrects up
//! to half of a block's check codewords, so [`design`] maps every hidden
//! module to its codeword and block, and accepts a layout only when the
//! spoiled codewords in *every* block stay within `safety` of that limit.
//! The rest of each block's budget is left for print wear, glare and blur.
//!
//! Function patterns (finders, separators, timing, alignment, format and
//! version information, the dark module) are never covered. Versions 7–10
//! have an alignment pattern in the centre, so a centred logo needs version
//! 6 or lower: 58 bytes at level H, 74 at Q, which is room for a URL.
//!
//! The data is never altered: [`Styled::dark`] holds every module's true
//! value, and [`Styled::covered`] says which ones the renderer leaves out.

use super::{
    ec::{self, Level},
    layout::{self, DataOrder, Grid, MAX_MODULES},
    rs, tables, QrError,
};

/// The outline the logo clears.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LogoShape {
    /// A rectangle.
    Square,
    /// An ellipse (a circle when width and height are equal).
    Circle,
}

/// A centred logo area.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Logo {
    pub shape: LogoShape,
    /// Width as a fraction of the symbol's side, quiet zone excluded.
    pub width: f64,
    /// Height as a fraction of the symbol's side.
    pub height: f64,
    /// Clear space around the logo, in modules.
    pub padding: f64,
}

/// Largest logo side accepted, as a fraction of the symbol.
pub const MAX_LOGO_FRACTION: f64 = 0.6;
/// Largest logo padding accepted, in modules.
pub const MAX_LOGO_PADDING: f64 = 4.0;

/// How to build a styled symbol.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Options {
    /// A fixed level, or `None` to take the strongest that fits (H, Q, M, L).
    pub level: Option<Level>,
    /// Smallest version to consider (1–10).
    pub min_version: usize,
    /// Largest version to consider (1–10). Lower it to keep modules large.
    pub max_version: usize,
    /// A fixed mask (0–7), or `None` for the lowest-penalty one.
    pub mask: Option<u8>,
    pub logo: Option<Logo>,
    /// Share of each block's correction budget a logo may use, in (0, 1].
    pub safety: f64,
}

impl Default for Options {
    fn default() -> Options {
        Options {
            level: None,
            min_version: 1,
            max_version: 10,
            mask: None,
            logo: None,
            safety: 0.5,
        }
    }
}

/// What a module is for. Renderers style each role differently; only data
/// and remainder modules may be covered by a logo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum Role {
    Data = 0,
    /// Data area beyond the last codeword bit.
    Remainder = 1,
    Finder = 2,
    /// The light ring around a finder.
    Separator = 3,
    Timing = 4,
    Alignment = 5,
    Format = 6,
    Version = 7,
    DarkModule = 8,
}

/// The logo's cost against the error-correction budget.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Budget {
    /// Reed–Solomon blocks in the symbol.
    pub blocks: usize,
    /// Check codewords per block.
    pub check: usize,
    /// Spoiled codewords a block may have, after the safety share.
    pub allowed: usize,
    /// Spoiled codewords per block (first `blocks` entries).
    pub damaged: [usize; ec::MAX_BLOCKS],
    /// Modules the logo hides.
    pub covered_modules: usize,
}

impl Budget {
    pub fn damaged(&self) -> &[usize] {
        &self.damaged[..self.blocks]
    }

    /// Codeword errors each block can correct at all.
    pub fn correctable(&self) -> usize {
        self.check / 2
    }

    /// The worst block's spoiled codewords.
    pub fn worst(&self) -> usize {
        self.damaged().iter().copied().max().unwrap_or(0)
    }

    /// Errors the worst block can still correct beyond the logo's damage.
    pub fn spare(&self) -> usize {
        self.correctable() - self.worst()
    }
}

/// A finished styled symbol.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Styled {
    pub level: Level,
    pub version: usize,
    pub mask: u8,
    pub size: usize,
    /// Every module's true value, 1 dark, row-major; first `size * size`.
    pub dark: [u8; MAX_MODULES],
    pub roles: [Role; MAX_MODULES],
    /// Modules inside the logo area, which a renderer leaves out.
    pub covered: [bool; MAX_MODULES],
    pub budget: Budget,
}

impl Styled {
    /// The `size * size` module bytes, row-major.
    pub fn modules(&self) -> &[u8] {
        &self.dark[..self.size * self.size]
    }

    /// The module roles, row-major.
    pub fn role_map(&self) -> &[Role] {
        &self.roles[..self.size * self.size]
    }

    /// The covered flags, row-major.
    pub fn covered_map(&self) -> &[bool] {
        &self.covered[..self.size * self.size]
    }
}

/// Builds a styled symbol for `data`. Levels are tried strongest first (or
/// only `options.level`), each from the smallest version up; the first
/// layout whose logo fits every block's budget wins.
///
/// Errors: `Empty`; `TooLong` when no allowed level and version holds the
/// data; `LogoTooLarge` when some do but the logo spoils too much of them
/// (or covers a function pattern) in all of them; `InvalidOptions`.
pub fn design(data: &[u8], options: &Options) -> Result<Styled, QrError> {
    validate(options)?;
    if data.is_empty() {
        return Err(QrError::Empty);
    }
    let strongest_first = [Level::H, Level::Q, Level::M, Level::L];
    let fixed = options.level.map(|level| [level]);
    let levels: &[Level] = match &fixed {
        Some(one) => one,
        None => &strongest_first,
    };
    let mut fitted = false;
    for &level in levels {
        for version in options.min_version..=options.max_version {
            if data.len() > ec::capacity_bytes(level, version) {
                continue;
            }
            fitted = true;
            if let Some(styled) = build(data, level, version, options) {
                return Ok(styled);
            }
        }
    }
    Err(if fitted {
        QrError::LogoTooLarge
    } else {
        QrError::TooLong
    })
}

fn validate(options: &Options) -> Result<(), QrError> {
    let fraction = |value: f64| value.is_finite() && value > 0.0 && value <= MAX_LOGO_FRACTION;
    let logo_ok = options.logo.is_none_or(|logo| {
        fraction(logo.width)
            && fraction(logo.height)
            && logo.padding.is_finite()
            && (0.0..=MAX_LOGO_PADDING).contains(&logo.padding)
    });
    let ok = logo_ok
        && (1..=10).contains(&options.min_version)
        && (options.min_version..=10).contains(&options.max_version)
        && options.mask.is_none_or(|mask| mask < 8)
        && options.safety.is_finite()
        && options.safety > 0.0
        && options.safety <= 1.0;
    if ok {
        Ok(())
    } else {
        Err(QrError::InvalidOptions)
    }
}

/// The symbol at one level and version, or `None` if the logo doesn't fit.
fn build(data: &[u8], level: Level, version: usize, options: &Options) -> Option<Styled> {
    let blocks = ec::blocks(level, version);
    let mut grid = Grid::with_function_patterns(version);
    let size = grid.size;
    let total = blocks.total();
    let covered = coverage(size, options.logo);
    if (0..size * size).any(|index| covered[index] && grid.reserved[index]) {
        return None;
    }
    let budget = budget_of(&grid, &blocks, &covered, options.safety);
    if budget.worst() > budget.allowed {
        return None;
    }

    let mut stream = [0u8; ec::MAX_CODEWORDS];
    codewords(data, version, &blocks, &mut stream);
    for (position, index) in DataOrder::new(&grid.reserved, size)
        .enumerate()
        .take(total * 8)
    {
        grid.dark[index] = (stream[position / 8] >> (7 - position % 8)) & 1;
    }

    let mut best: Option<(u32, u8, [u8; MAX_MODULES])> = None;
    for mask in 0..8u8 {
        if options.mask.is_some_and(|fixed| fixed != mask) {
            continue;
        }
        let mut masked = grid.dark;
        for index in DataOrder::new(&grid.reserved, size) {
            if layout::mask_applies(mask, index / size, index % size) {
                masked[index] ^= 1;
            }
        }
        layout::write_format_bits(&mut masked, size, ec::format_bits(level, mask));
        // Score what a reader sees: the logo area renders light.
        let mut visible = masked;
        for (module, &hidden) in visible.iter_mut().zip(covered.iter()) {
            if hidden {
                *module = 0;
            }
        }
        let score = layout::penalty(&visible[..size * size], size);
        if best.as_ref().is_none_or(|(lowest, _, _)| score < *lowest) {
            best = Some((score, mask, masked));
        }
    }
    let (_, mask, dark) = best?;
    Some(Styled {
        level,
        version,
        mask,
        size,
        dark,
        roles: roles(&grid, version, total),
        covered,
        budget,
    })
}

/// Modules the padded logo touches. A module counts if any part of it lies
/// inside the outline, so the renderer may clear the whole outline.
fn coverage(size: usize, logo: Option<Logo>) -> [bool; MAX_MODULES] {
    let mut covered = [false; MAX_MODULES];
    let Some(logo) = logo else {
        return covered;
    };
    let side = size as f64;
    let centre = side / 2.0;
    let half_w = logo.width * side / 2.0 + logo.padding;
    let half_h = logo.height * side / 2.0 + logo.padding;
    for y in 0..size {
        for x in 0..size {
            let (x0, y0) = (x as f64, y as f64);
            covered[y * size + x] = match logo.shape {
                LogoShape::Square => {
                    x0 + 1.0 > centre - half_w
                        && x0 < centre + half_w
                        && y0 + 1.0 > centre - half_h
                        && y0 < centre + half_h
                }
                LogoShape::Circle => {
                    // The module's nearest point to the centre.
                    let nx = centre.clamp(x0, x0 + 1.0);
                    let ny = centre.clamp(y0, y0 + 1.0);
                    let (dx, dy) = ((nx - centre) / half_w, (ny - centre) / half_h);
                    dx * dx + dy * dy < 1.0
                }
            };
        }
    }
    covered
}

/// Counts, per block, the codewords with at least one covered module.
fn budget_of(
    grid: &Grid,
    blocks: &ec::Blocks,
    covered: &[bool; MAX_MODULES],
    safety: f64,
) -> Budget {
    let total = blocks.total();
    let owner = block_of_codeword(blocks);
    let mut spoiled = [false; ec::MAX_CODEWORDS];
    let mut covered_modules = 0;
    for (position, index) in grid.data_order().enumerate() {
        if !covered[index] {
            continue;
        }
        covered_modules += 1;
        if position < total * 8 {
            spoiled[position / 8] = true;
        }
    }
    let mut damaged = [0usize; ec::MAX_BLOCKS];
    for (codeword, &bad) in spoiled[..total].iter().enumerate() {
        if bad {
            damaged[owner[codeword]] += 1;
        }
    }
    Budget {
        blocks: blocks.count,
        check: blocks.check,
        allowed: (safety * (blocks.check / 2) as f64).floor() as usize,
        damaged,
        covered_modules,
    }
}

/// The block each codeword (in placement order) belongs to: data codewords
/// interleaved across blocks, then check codewords the same way.
fn block_of_codeword(blocks: &ec::Blocks) -> [usize; ec::MAX_CODEWORDS] {
    let mut owner = [0usize; ec::MAX_CODEWORDS];
    let lengths = blocks.as_slice();
    let longest = lengths.iter().copied().max().unwrap_or(0);
    let mut k = 0;
    for i in 0..longest {
        for (block, &length) in lengths.iter().enumerate() {
            if i < length {
                owner[k] = block;
                k += 1;
            }
        }
    }
    for _ in 0..blocks.check {
        for block in 0..blocks.count {
            owner[k] = block;
            k += 1;
        }
    }
    owner
}

/// Writes the interleaved data and check codewords of `data` into `out`.
/// The same steps as `encode.rs`, for any level's block layout.
fn codewords(data: &[u8], version: usize, blocks: &ec::Blocks, out: &mut [u8; ec::MAX_CODEWORDS]) {
    let capacity = blocks.data_total();
    let mut stream = [0u8; ec::MAX_CODEWORDS];
    let mut bits = 0usize;
    let mut push = |stream: &mut [u8], value: u32, width: usize| {
        for shift in (0..width).rev() {
            stream[bits / 8] |= (((value >> shift) & 1) as u8) << (7 - bits % 8);
            bits += 1;
        }
    };
    push(&mut stream, 0b0100, 4);
    push(&mut stream, data.len() as u32, tables::count_bits(version));
    for &byte in data {
        push(&mut stream, u32::from(byte), 8);
    }
    let used = 4 + tables::count_bits(version) + 8 * data.len();
    push(&mut stream, 0, (capacity * 8 - used).min(4));
    let filled = (used + (capacity * 8 - used).min(4)).div_ceil(8);
    for (offset, slot) in stream[filled..capacity].iter_mut().enumerate() {
        *slot = if offset.is_multiple_of(2) { 0xEC } else { 0x11 };
    }

    let lengths = blocks.as_slice();
    let mut starts = [0usize; ec::MAX_BLOCKS];
    let mut checks = [[0u8; rs::MAX_CHECK]; ec::MAX_BLOCKS];
    let mut offset = 0;
    for (index, &length) in lengths.iter().enumerate() {
        starts[index] = offset;
        rs::encode_into(
            &stream[offset..offset + length],
            &mut checks[index][..blocks.check],
        );
        offset += length;
    }
    let mut k = 0;
    let longest = lengths.iter().copied().max().unwrap_or(0);
    for i in 0..longest {
        for (index, &length) in lengths.iter().enumerate() {
            if i < length {
                out[k] = stream[starts[index] + i];
                k += 1;
            }
        }
    }
    for i in 0..blocks.check {
        for block in &checks[..blocks.count] {
            out[k] = block[i];
            k += 1;
        }
    }
}

/// Each module's role, from the symbol's fixed geometry.
fn roles(grid: &Grid, version: usize, total_codewords: usize) -> [Role; MAX_MODULES] {
    let size = grid.size;
    let mut roles = [Role::Data; MAX_MODULES];
    for (position, index) in grid.data_order().enumerate() {
        if position >= total_codewords * 8 {
            roles[index] = Role::Remainder;
        }
    }
    let set = |roles: &mut [Role; MAX_MODULES], x: usize, y: usize, role: Role| {
        roles[y * size + x] = role;
    };
    for i in 8..size - 8 {
        set(&mut roles, 6, i, Role::Timing);
        set(&mut roles, i, 6, Role::Timing);
    }
    let last = size - 7;
    for &cx in tables::ALIGNMENT[version - 1] {
        for &cy in tables::ALIGNMENT[version - 1] {
            if [(6, 6), (6, last), (last, 6)].contains(&(cx, cy)) {
                continue;
            }
            for y in cy - 2..=cy + 2 {
                for x in cx - 2..=cx + 2 {
                    set(&mut roles, x, y, Role::Alignment);
                }
            }
        }
    }
    for (fx, fy) in [(0usize, 0usize), (size - 7, 0), (0, size - 7)] {
        for dy in -4isize..=4 {
            for dx in -4isize..=4 {
                let (x, y) = (fx as isize + 3 + dx, fy as isize + 3 + dy);
                if x < 0 || y < 0 || x >= size as isize || y >= size as isize {
                    continue;
                }
                let ring = dx.abs().max(dy.abs());
                let role = if ring == 4 {
                    Role::Separator
                } else {
                    Role::Finder
                };
                set(&mut roles, x as usize, y as usize, role);
            }
        }
    }
    for (x, y, _) in layout::format_modules(size) {
        set(&mut roles, x, y, Role::Format);
    }
    if version >= 7 {
        for i in 0..18 {
            let (a, b) = (size - 11 + i % 3, i / 3);
            set(&mut roles, a, b, Role::Version);
            set(&mut roles, b, a, Role::Version);
        }
    }
    set(&mut roles, 8, size - 8, Role::DarkModule);
    roles
}

#[cfg(all(test, feature = "decode"))]
mod tests {
    use super::*;
    use crate::decode::{decode, Frame};

    const URL: &[u8] = b"https://journey-to-code.org/cards/jane-doe";

    fn logo(shape: LogoShape, fraction: f64) -> Option<Logo> {
        Some(Logo {
            shape,
            width: fraction,
            height: fraction,
            padding: 0.5,
        })
    }

    /// Draws the symbol with the covered modules filled by `fill(x, y)`:
    /// 0 light, 1 dark. A logo can be anything, so tests try the extremes.
    fn render_with(styled: &Styled, scale: usize, fill: impl Fn(usize, usize) -> u8) -> Vec<u8> {
        let quiet = 4;
        let size = styled.size;
        let side = (size + 2 * quiet) * scale;
        let mut luma = vec![255u8; side * side];
        for y in 0..size {
            for x in 0..size {
                let index = y * size + x;
                let dark = if styled.covered[index] {
                    fill(x, y)
                } else {
                    styled.dark[index]
                };
                if dark == 1 {
                    for py in 0..scale {
                        let start = ((y + quiet) * scale + py) * side + (x + quiet) * scale;
                        luma[start..start + scale].fill(0);
                    }
                }
            }
        }
        luma
    }

    fn read(styled: &Styled, fill: impl Fn(usize, usize) -> u8) -> Result<Vec<u8>, QrError> {
        let scale = 5;
        let luma = render_with(styled, scale, fill);
        let side = (styled.size + 8) * scale;
        decode(&Frame {
            width: side,
            height: side,
            luma: &luma,
        })
    }

    fn assert_reads_whatever_the_logo(styled: &Styled, data: &[u8]) {
        let noise = |x: usize, y: usize| (((x * 7919 + y * 104_729) >> 3) & 1) as u8;
        let inverse = |x: usize, y: usize| 1 - styled.dark[y * styled.size + x];
        assert_eq!(read(styled, |_, _| 0).as_deref(), Ok(data), "light logo");
        assert_eq!(read(styled, |_, _| 1).as_deref(), Ok(data), "dark logo");
        assert_eq!(read(styled, noise).as_deref(), Ok(data), "noisy logo");
        assert_eq!(
            read(styled, inverse).as_deref(),
            Ok(data),
            "every module wrong"
        );
    }

    #[test]
    fn every_level_version_and_mask_reads_back() {
        for level in Level::ALL {
            for version in 1..=10 {
                let data: Vec<u8> = (0..ec::capacity_bytes(level, version))
                    .map(|i| b'a' + (i % 26) as u8)
                    .collect();
                for mask in 0..8 {
                    let options = Options {
                        level: Some(level),
                        min_version: version,
                        max_version: version,
                        mask: Some(mask),
                        ..Options::default()
                    };
                    let styled = design(&data, &options).unwrap();
                    assert_eq!((styled.version, styled.mask), (version, mask));
                    assert_eq!(
                        read(&styled, |_, _| 0).as_deref(),
                        Ok(&data[..]),
                        "{level:?} v{version} mask {mask}"
                    );
                }
            }
        }
    }

    #[test]
    fn level_m_without_a_logo_draws_what_encode_draws() {
        for data in [&b"A"[..], URL, &[b'z'; 213]] {
            let plain = crate::encode(data).unwrap();
            let options = Options {
                level: Some(Level::M),
                ..Options::default()
            };
            let styled = design(data, &options).unwrap();
            assert_eq!(styled.modules(), plain.modules());
        }
    }

    #[test]
    fn a_logo_never_stops_the_symbol_reading() {
        let mut drawn = 0;
        for shape in [LogoShape::Square, LogoShape::Circle] {
            for fraction in [0.1, 0.15, 0.2, 0.25, 0.3, 0.35] {
                for safety in [0.5, 1.0] {
                    let options = Options {
                        logo: logo(shape, fraction),
                        safety,
                        ..Options::default()
                    };
                    let Ok(styled) = design(URL, &options) else {
                        continue;
                    };
                    drawn += 1;
                    assert!(styled.budget.covered_modules > 0);
                    assert!(styled.budget.worst() <= styled.budget.allowed);
                    assert_reads_whatever_the_logo(&styled, URL);
                }
            }
        }
        assert!(drawn >= 8, "most sizes fit; {drawn} did");
    }

    #[test]
    fn a_business_card_url_takes_a_fifth_of_the_symbol() {
        let options = Options {
            logo: logo(LogoShape::Circle, 0.22),
            ..Options::default()
        };
        let styled = design(URL, &options).unwrap();
        assert_eq!(styled.level, Level::H);
        assert!(styled.version <= 6, "kept clear of the centre alignment");
        assert!(styled.budget.spare() > 0);
    }

    #[test]
    fn the_logo_never_covers_a_function_pattern() {
        for fraction in [0.2, 0.3, 0.4] {
            let options = Options {
                logo: logo(LogoShape::Square, fraction),
                safety: 1.0,
                ..Options::default()
            };
            let Ok(styled) = design(URL, &options) else {
                continue;
            };
            for (role, &covered) in styled.role_map().iter().zip(styled.covered_map()) {
                if covered {
                    assert!(matches!(role, Role::Data | Role::Remainder), "{role:?}");
                }
            }
        }
    }

    #[test]
    fn an_oversized_logo_is_refused_not_drawn() {
        for safety in [0.5, 1.0] {
            let options = Options {
                logo: logo(LogoShape::Square, 0.6),
                safety,
                ..Options::default()
            };
            assert_eq!(design(URL, &options), Err(QrError::LogoTooLarge));
        }
    }

    #[test]
    fn options_are_checked() {
        let defaults = Options::default();
        let bad = [
            Options {
                min_version: 0,
                ..defaults
            },
            Options {
                min_version: 5,
                max_version: 4,
                ..defaults
            },
            Options {
                mask: Some(8),
                ..defaults
            },
            Options {
                safety: 0.0,
                ..defaults
            },
            Options {
                safety: f64::NAN,
                ..defaults
            },
            Options {
                logo: logo(LogoShape::Circle, 0.9),
                ..defaults
            },
            Options {
                logo: Some(Logo {
                    shape: LogoShape::Square,
                    width: 0.2,
                    height: 0.2,
                    padding: -1.0,
                }),
                ..defaults
            },
        ];
        for options in bad {
            assert_eq!(
                design(URL, &options),
                Err(QrError::InvalidOptions),
                "{options:?}"
            );
        }
        assert_eq!(design(b"", &defaults), Err(QrError::Empty));
        let options = Options {
            level: Some(Level::H),
            ..defaults
        };
        assert_eq!(design(&[b'a'; 120], &options), Err(QrError::TooLong));
    }

    #[test]
    fn typical_urls_take_a_quarter_logo_at_the_default_safety() {
        for length in [20usize, 30, 42, 58] {
            let data = vec![b'a'; length];
            let options = Options {
                logo: logo(LogoShape::Circle, 0.25),
                ..Options::default()
            };
            let styled = design(&data, &options).unwrap();
            assert_eq!(styled.level, Level::H, "{length} bytes");
            assert!(styled.version <= 6, "{length} bytes");
        }
    }

    #[test]
    fn roles_cover_the_fixed_structure() {
        let styled = design(URL, &Options::default()).unwrap();
        let size = styled.size;
        let role = |x: usize, y: usize| styled.roles[y * size + x];
        assert_eq!(role(0, 0), Role::Finder);
        assert_eq!(role(7, 7), Role::Separator);
        assert_eq!(role(8, 0), Role::Format);
        assert_eq!(role(6, 10), Role::Timing);
        assert_eq!(role(8, size - 8), Role::DarkModule);
        assert_eq!(role(size - 7, size - 7), Role::Alignment);
        let big = design(&[b'a'; 100], &Options::default()).unwrap();
        assert!(big.version >= 7);
        assert_eq!(big.roles[big.size - 11], Role::Version);
    }
}
