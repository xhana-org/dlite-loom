#![no_std]

pub trait FileProbe<P: ?Sized> {
    fn is_file(&self, path: &P) -> bool;
}

pub struct BundleFile<P, B> {
    pub relative: P,
    pub bytes: B,
}

pub trait Shell: Sized {
    type Reader;
    type Writer;
    fn open(cols: u16, rows: u16) -> Option<(Self, Self::Reader, Self::Writer)>;
    fn resize(&self, cols: u16, rows: u16) -> bool;
}
