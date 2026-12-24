pub mod embedded;
pub mod format;
pub mod model;
pub mod psd;
pub mod raster;
pub mod shmc;
pub mod spreadsheet;
pub mod tiff_eps;

pub use format::{classify, FormatStrategy};
pub use spreadsheet::SpreadsheetData;
