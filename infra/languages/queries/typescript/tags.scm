; A class implementing an interface; the capture is the whole class, so it says where the class ends.
(_ (class_heritage (implements_clause (type_identifier) @name))) @reference.implementation
(_ (class_heritage (implements_clause (generic_type name: (type_identifier) @name)))) @reference.implementation

; Declarations at the top of a module, exported or not, whatever their value. Ones inside a function or block are
; its locals (locals.scm), not the module's.
(program (lexical_declaration (variable_declarator name: (identifier) @name) @definition.variable))
(program (variable_declaration (variable_declarator name: (identifier) @name) @definition.variable))
(program (export_statement declaration: (lexical_declaration (variable_declarator name: (identifier) @name) @definition.variable)))
(program (export_statement declaration: (variable_declaration (variable_declarator name: (identifier) @name) @definition.variable)))

; Types and enums at the top of a module.
(program (type_alias_declaration name: (type_identifier) @name) @definition.type)
(program (export_statement declaration: (type_alias_declaration name: (type_identifier) @name) @definition.type))
(program (enum_declaration name: (identifier) @name) @definition.enum)
(program (export_statement declaration: (enum_declaration name: (identifier) @name) @definition.enum))

; Names a destructuring at the top of a module binds: `const { a, b: c } = o`, `const [d, e] = l`.
(program (lexical_declaration (variable_declarator name: [
  (object_pattern (shorthand_property_identifier_pattern) @name)
  (object_pattern (pair_pattern value: (identifier) @name))
  (array_pattern (identifier) @name)]) @definition.variable))
(program (variable_declaration (variable_declarator name: [
  (object_pattern (shorthand_property_identifier_pattern) @name)
  (object_pattern (pair_pattern value: (identifier) @name))
  (array_pattern (identifier) @name)]) @definition.variable))
(program (export_statement declaration: (lexical_declaration (variable_declarator name: [
  (object_pattern (shorthand_property_identifier_pattern) @name)
  (object_pattern (pair_pattern value: (identifier) @name))
  (array_pattern (identifier) @name)]) @definition.variable)))
(program (export_statement declaration: (variable_declaration (variable_declarator name: [
  (object_pattern (shorthand_property_identifier_pattern) @name)
  (object_pattern (pair_pattern value: (identifier) @name))
  (array_pattern (identifier) @name)]) @definition.variable)))
