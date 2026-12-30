; php/imports.scm (ours)
; What a file takes from elsewhere, as written: @import is the path, module or file name.
(namespace_use_clause [(qualified_name) (name)] @import)
(require_once_expression (string) @import)
(require_expression (string) @import)
(include_expression (string) @import)
(include_once_expression (string) @import)
