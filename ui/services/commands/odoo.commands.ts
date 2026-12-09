export interface OdooLoginPayload {
  email: string;
  apiKeyOrPassword: string;
}

export async function odooLogin(credential: OdooLoginPayload) {
  console.log(credential.email);
}
