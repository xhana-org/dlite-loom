; rust/imports.scm (ours)
; What a file takes from elsewhere, as written: @import is the path, module or file name.
(use_declaration argument: [(scoped_identifier) (identifier)] @import)
(scoped_use_list path: (_) @import)
(use_as_clause path: (_) @import)
(use_wildcard [(scoped_identifier) (identifier)] @import)
(mod_item name: (identifier) @import !body)
(extern_crate_declaration name: (identifier) @import)
