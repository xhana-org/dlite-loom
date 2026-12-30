; A class implementing an interface.
(implements_clause (type_identifier) @name) @reference.implementation
(implements_clause (generic_type name: (type_identifier) @name)) @reference.implementation

; Declarations at the top of a module, exported or not, whatever their value. Ones inside a function or block are
; its locals (locals.scm), not the module's.
(program (lexical_declaration (variable_declarator name: (identifier) @name) @definition.variable))
(program (variable_declaration (variable_declarator name: (identifier) @name) @definition.variable))
(program (export_statement declaration: (lexical_declaration (variable_declarator name: (identifier) @name) @definition.variable)))
(program (export_statement declaration: (variable_declaration (variable_declarator name: (identifier) @name) @definition.variable)))

; A name used as a value, not called: a property read, an argument passed.
(member_expression property: (property_identifier) @name) @reference.member
(arguments (identifier) @name) @reference.value

; Types and enums at the top of a module.
(program (type_alias_declaration name: (type_identifier) @name) @definition.type)
(program (export_statement declaration: (type_alias_declaration name: (type_identifier) @name) @definition.type))
(program (enum_declaration name: (identifier) @name) @definition.enum)
(program (export_statement declaration: (enum_declaration name: (identifier) @name) @definition.enum))

; A component used as an element (capitalized: a lowercase tag is the platform's own), and a name handed to an attribute.
(jsx_opening_element name: (identifier) @name (#match? @name "^[A-Z]")) @reference.jsx
(jsx_self_closing_element name: (identifier) @name (#match? @name "^[A-Z]")) @reference.jsx
(jsx_expression (identifier) @name) @reference.value
