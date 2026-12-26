//! Cofre do sistema para a sessão do Supabase. No Windows, é o Gerenciador de Credenciais,
//! que aceita até 2560 bytes por valor; quem divide a sessão em partes é `packages/data`.

use keyring_core::{Entry, Error};

/// `tauri dev` usa um nome próprio, para não disputar a sessão com o app instalado.
const SERVICE: &str = if cfg!(debug_assertions) {
  "app.liferpg.desktop.dev"
} else {
  "app.liferpg.desktop"
};

/// Persistência `Local`: a credencial fica neste PC e não acompanha perfis móveis de domínio.
#[cfg(windows)]
fn entry(service: &str, name: &str) -> Result<Entry, Error> {
  use keyring_core::api::CredentialStoreApi;
  use std::collections::HashMap;

  windows_native_keyring_store::Store::new()?.build(
    service,
    name,
    Some(&HashMap::from([("persistence", "Local")])),
  )
}

/// Fora do Windows não há cofre: o app avisa e guarda a sessão só na memória.
#[cfg(not(windows))]
fn entry(_service: &str, _name: &str) -> Result<Entry, Error> {
  Err(Error::NoDefaultStore)
}

/// Só o tipo da falha: a mensagem de alguns erros do cofre pode trazer o conteúdo guardado.
fn describe(error: Error) -> String {
  match error {
    Error::NoStorageAccess(_) => "cofre do sistema sem acesso",
    Error::TooLong(..) => "valor grande demais para o cofre",
    _ => "falha no cofre do sistema",
  }
  .to_string()
}

fn read(service: &str, name: &str) -> Result<Option<String>, Error> {
  match entry(service, name)?.get_secret() {
    Ok(bytes) => String::from_utf8(bytes)
      .map(Some)
      .map_err(|e| Error::BadEncoding(e.into_bytes())),
    Err(Error::NoEntry) => Ok(None),
    Err(e) => Err(e),
  }
}

fn write(service: &str, name: &str, value: &str) -> Result<(), Error> {
  entry(service, name)?.set_secret(value.as_bytes())
}

fn remove(service: &str, name: &str) -> Result<(), Error> {
  match entry(service, name)?.delete_credential() {
    Ok(()) | Err(Error::NoEntry) => Ok(()),
    Err(e) => Err(e),
  }
}

// `async` tira a chamada da thread da janela.
#[tauri::command(async)]
pub fn vault_get(name: &str) -> Result<Option<String>, String> {
  read(SERVICE, name).map_err(describe)
}

#[tauri::command(async)]
pub fn vault_set(name: &str, value: &str) -> Result<(), String> {
  write(SERVICE, name, value).map_err(describe)
}

#[tauri::command(async)]
pub fn vault_delete(name: &str) -> Result<(), String> {
  remove(SERVICE, name).map_err(describe)
}

#[cfg(all(test, windows))]
mod tests {
  use super::*;

  /// Usa o cofre de verdade, com nome próprio e valor sintético, e apaga no fim.
  #[test]
  fn guarda_le_e_apaga_no_cofre() {
    let service = format!("app.liferpg.desktop.teste.{}", std::process::id());
    let value = "é".repeat(1000); // 2000 bytes, o tamanho de uma parte cheia
    assert_eq!(read(&service, "parte").unwrap(), None);
    write(&service, "parte", &value).unwrap();
    let stored = read(&service, "parte");
    let too_long = write(&service, "grande", &"x".repeat(2561));
    remove(&service, "parte").unwrap();
    assert_eq!(stored.unwrap(), Some(value));
    assert!(too_long.is_err());
    assert_eq!(read(&service, "parte").unwrap(), None);
    remove(&service, "parte").unwrap(); // apagar de novo não é erro
  }
}
