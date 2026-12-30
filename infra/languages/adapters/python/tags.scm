; queries/tags.scm
(module (expression_statement (assignment left: (identifier) @name) @definition.constant))

(class_definition
  name: (identifier) @name) @definition.class

(function_definition
  name: (identifier) @name) @definition.function

(call
  function: [
      (identifier) @name
      (attribute
        attribute: (identifier) @name)
  ]) @reference.call

; python/tags.scm (ours)
; A class's base classes.
(class_definition superclasses: (argument_list (identifier) @name)) @reference.implementation

; Type aliases at the top of a module.
(module (type_alias_statement left: (type (identifier) @name)) @definition.type)
