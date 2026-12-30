; ruby/imports.scm (ours)
; What a file takes from elsewhere, as written: @import is the path, module or file name.
(call method: (identifier) @_load arguments: (argument_list . (string (string_content) @import))
  (#any-of? @_load "require" "require_relative" "load"))
