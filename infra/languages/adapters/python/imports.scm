; python/imports.scm (ours)
; What a file takes from elsewhere, as written: @import is the path, module or file name.
(import_statement name: (dotted_name) @import)
(import_statement name: (aliased_import name: (dotted_name) @import))
(import_from_statement module_name: (_) @import)
