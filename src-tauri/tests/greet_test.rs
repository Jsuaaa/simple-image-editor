use simple_image_editor_lib::greet;

#[test]
fn test_greet_happy_path() {
    let result = greet("simple-image-editor").expect("greet falló con input válido");
    assert_eq!(result, "Hello, simple-image-editor!");
}

#[test]
fn test_greet_rejects_empty_name() {
    let result = greet("   ");
    assert!(result.is_err(), "greet debería rechazar nombres en blanco");
}
