; A class's base classes.
(class_definition superclasses: (argument_list (identifier) @name)) @reference.implementation

; Type aliases at the top of a module.
(module (type_alias_statement left: (type (identifier) @name)) @definition.type)
