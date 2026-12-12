#![no_std]

pub trait FileProbe<P: ?Sized> {
    fn is_file(&self, path: &P) -> bool;
}

pub struct BundleFile<P, B> {
    pub relative: P,
    pub bytes: B,
}
