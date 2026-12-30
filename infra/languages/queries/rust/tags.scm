; Implementations of a generic or path-named trait, which the grammar's own tags leave out.
(impl_item trait: (generic_type type: (type_identifier) @name)) @reference.implementation
(impl_item trait: (scoped_type_identifier name: (type_identifier) @name)) @reference.implementation

; Constants and statics of a module (or an impl or trait): not the ones inside a function.
(source_file (const_item name: (identifier) @name) @definition.constant)
(source_file (static_item name: (identifier) @name) @definition.constant)
(declaration_list (const_item name: (identifier) @name) @definition.constant)
(declaration_list (static_item name: (identifier) @name) @definition.constant)

; Methods and types a trait declares without a body.
(declaration_list (function_signature_item name: (identifier) @name) @definition.method)
(declaration_list (associated_type name: (type_identifier) @name) @definition.type)
