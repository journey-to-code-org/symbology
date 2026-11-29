//! Error-correction levels L, M, Q and H (ISO/IEC 18004 table 9) for versions
//! 1–10, and the format words that name them.
//!
//! `tables.rs` keeps Kin's level M tables unchanged; this module adds the
//! other three so a symbol can carry a logo (Q and H recover 25% and 30% of
//! their codewords). The level M rows here are checked against `tables.rs`.

use super::tables;

/// An error-correction level, weakest first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Level {
    /// About 7% of codewords recoverable.
    L,
    /// About 15%: Kin's level, and [`crate::encode()`]'s.
    M,
    /// About 25%.
    Q,
    /// About 30%.
    H,
}

impl Level {
    /// Every level, weakest first.
    pub const ALL: [Level; 4] = [Level::L, Level::M, Level::Q, Level::H];

    /// The level's two bits in the format information.
    pub fn format_bits(self) -> u32 {
        match self {
            Level::L => 0b01,
            Level::M => 0b00,
            Level::Q => 0b11,
            Level::H => 0b10,
        }
    }

    /// The wire number (0 L, 1 M, 2 Q, 3 H).
    pub fn number(self) -> u8 {
        self as u8
    }

    /// The level with wire number `number`.
    pub fn from_number(number: u8) -> Option<Level> {
        Level::ALL.get(usize::from(number)).copied()
    }
}

/// (check codewords per block, (blocks, data codewords) for each of the two
/// groups), per level, then per version.
type Row = (usize, (usize, usize), (usize, usize));

const TABLE: [[Row; 10]; 4] = [
    [
        (7, (1, 19), (0, 0)),
        (10, (1, 34), (0, 0)),
        (15, (1, 55), (0, 0)),
        (20, (1, 80), (0, 0)),
        (26, (1, 108), (0, 0)),
        (18, (2, 68), (0, 0)),
        (20, (2, 78), (0, 0)),
        (24, (2, 97), (0, 0)),
        (30, (2, 116), (0, 0)),
        (18, (2, 68), (2, 69)),
    ],
    [
        (10, (1, 16), (0, 0)),
        (16, (1, 28), (0, 0)),
        (26, (1, 44), (0, 0)),
        (18, (2, 32), (0, 0)),
        (24, (2, 43), (0, 0)),
        (16, (4, 27), (0, 0)),
        (18, (4, 31), (0, 0)),
        (22, (2, 38), (2, 39)),
        (22, (3, 36), (2, 37)),
        (26, (4, 43), (1, 44)),
    ],
    [
        (13, (1, 13), (0, 0)),
        (22, (1, 22), (0, 0)),
        (18, (2, 17), (0, 0)),
        (26, (2, 24), (0, 0)),
        (18, (2, 15), (2, 16)),
        (24, (4, 19), (0, 0)),
        (18, (2, 14), (4, 15)),
        (22, (4, 18), (2, 19)),
        (20, (4, 16), (4, 17)),
        (24, (6, 19), (2, 20)),
    ],
    [
        (17, (1, 9), (0, 0)),
        (28, (1, 16), (0, 0)),
        (22, (2, 13), (0, 0)),
        (16, (4, 9), (0, 0)),
        (22, (2, 11), (2, 12)),
        (28, (4, 15), (0, 0)),
        (26, (4, 13), (1, 14)),
        (26, (4, 14), (2, 15)),
        (24, (4, 12), (4, 13)),
        (28, (6, 15), (2, 16)),
    ],
];

/// Most blocks any level and version uses (version 10 at H).
pub const MAX_BLOCKS: usize = 8;
/// Largest data-plus-check block (version 9 at L: 116 + 30).
pub const MAX_BLOCK_BYTES: usize = 146;
/// Most data codewords in a symbol (version 10 at L).
pub const MAX_DATA_CODEWORDS: usize = 274;
/// Most codewords in a symbol; the same at every level.
pub const MAX_CODEWORDS: usize = tables::MAX_CODEWORDS;

/// The data-codeword count of each block, in order, in fixed storage.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Blocks {
    pub count: usize,
    pub data: [usize; MAX_BLOCKS],
    /// Check codewords per block.
    pub check: usize,
}

impl Blocks {
    pub fn as_slice(&self) -> &[usize] {
        &self.data[..self.count]
    }

    /// Data codewords in the symbol.
    pub fn data_total(&self) -> usize {
        self.as_slice().iter().sum()
    }

    /// Data and check codewords in the symbol.
    pub fn total(&self) -> usize {
        self.data_total() + self.count * self.check
    }
}

/// The block layout of `version` (1–10) at `level`.
pub fn blocks(level: Level, version: usize) -> Blocks {
    let (check, (n1, d1), (n2, d2)) = TABLE[level as usize][version - 1];
    let mut blocks = Blocks {
        count: n1 + n2,
        data: [0; MAX_BLOCKS],
        check,
    };
    for (slot, length) in blocks
        .data
        .iter_mut()
        .zip(std::iter::repeat_n(d1, n1).chain(std::iter::repeat_n(d2, n2)))
    {
        *slot = length;
    }
    blocks
}

/// The longest byte-mode payload `version` holds at `level`.
pub fn capacity_bytes(level: Level, version: usize) -> usize {
    let bits = blocks(level, version).data_total() * 8;
    (bits - 4 - tables::count_bits(version)) / 8
}

/// Format information for `level` and `mask`: BCH(15,5), then masked.
pub fn format_bits(level: Level, mask: u8) -> u32 {
    const GENERATOR: u32 = 0x537;
    const MASK: u32 = 0x5412;
    let data = (level.format_bits() << 3) | u32::from(mask);
    let mut remainder = data;
    for _ in 0..10 {
        remainder = (remainder << 1) ^ ((remainder >> 9) * GENERATOR);
    }
    ((data << 10) | remainder) ^ MASK
}

/// All 32 valid format words, with the level and mask each names.
pub fn all_format_words() -> [(Level, u8, u32); 32] {
    let mut words = [(Level::M, 0u8, 0u32); 32];
    for (index, slot) in words.iter_mut().enumerate() {
        let level = Level::ALL[index / 8];
        let mask = (index % 8) as u8;
        *slot = (level, mask, format_bits(level, mask));
    }
    words
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::layout;

    #[test]
    fn level_m_matches_kins_tables() {
        for version in 1..=10 {
            let ours = blocks(Level::M, version);
            let kin = tables::block_data_lengths(version);
            assert_eq!(ours.as_slice(), kin.as_slice(), "version {version}");
            assert_eq!(ours.check, tables::EC_PER_BLOCK[version - 1]);
            assert_eq!(ours.data_total(), tables::DATA_CODEWORDS[version - 1]);
        }
        for mask in 0..8 {
            assert_eq!(format_bits(Level::M, mask), layout::format_bits(mask));
        }
    }

    #[test]
    fn every_level_fills_the_same_codeword_total() {
        const TOTALS: [usize; 10] = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
        for level in Level::ALL {
            for version in 1..=10 {
                let layout = blocks(level, version);
                assert_eq!(layout.total(), TOTALS[version - 1], "{level:?} {version}");
                assert!(layout.count <= MAX_BLOCKS);
                assert!(layout.check <= crate::rs::MAX_CHECK);
                assert!(layout.data_total() <= MAX_DATA_CODEWORDS);
                let longest = layout.as_slice().iter().max().copied().unwrap_or(0);
                assert!(longest + layout.check <= MAX_BLOCK_BYTES);
            }
        }
    }

    #[test]
    fn stronger_levels_hold_less() {
        for version in 1..=10 {
            let capacities = Level::ALL.map(|level| capacity_bytes(level, version));
            assert!(capacities.windows(2).all(|pair| pair[0] > pair[1]));
        }
        assert_eq!(capacity_bytes(Level::M, 10), crate::MAX_BYTES);
        assert_eq!(capacity_bytes(Level::H, 10), 119);
    }

    #[test]
    fn format_words_are_distinct_and_far_apart() {
        let words = all_format_words();
        for (i, a) in words.iter().enumerate() {
            for b in &words[i + 1..] {
                assert!((a.2 ^ b.2).count_ones() >= 7, "{a:?} {b:?}");
            }
        }
    }
}
