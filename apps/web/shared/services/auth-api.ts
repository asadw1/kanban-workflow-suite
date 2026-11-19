/**
 * @file auth-api.ts
 * @description Typed client for the `/auth/*` endpoints. It is deliberately not a `DataService`:
 * authentication is a set of commands (register, login, logout) plus one query (`me`), not a
 * CRUD resource, so extending the CRUD base would only inherit operations that make no sense
 * (Interface Segregation). The service performs the calls and validates responses; adopting the
 * token and seeding the cache is the job of the hooks that call it.
 */
import {
  AuthResponseSchema,
  UserDtoSchema,
  type AuthResponse,
  type LoginRequest,
  type RegisterRequest,
  type UserDto,
} from "shared-types";
import type { HttpClient } from "@/shared/services/http-client.types";

/** Collaborators of {@link AuthApi}. */
export interface AuthApiClients {
  /**
   * Client without refresh-and-retry, used for the credential endpoints. A 401 from login means
   * "wrong password" and must not trigger a token refresh.
   */
  authHttp: HttpClient;
  /** Authenticated client, used for `GET /auth/me`. */
  http: HttpClient;
}

/** Authentication endpoints. */
export class AuthApi {
  /** @param clients - Injected transports. */
  constructor(private readonly clients: AuthApiClients) {}

  /**
   * Creates an account and signs it in.
   *
   * @param input - Validated registration form values.
   * @returns The access token and the new user. The refresh cookie is set by the server.
   * @throws ApiError, for example 409 `EMAIL_TAKEN`, 429 `RATE_LIMITED`.
   */
  register(input: RegisterRequest): Promise<AuthResponse> {
    return this.clients.authHttp.request(
      { method: "POST", path: "/auth/register", body: input },
      AuthResponseSchema,
    );
  }

  /**
   * Signs in with email and password.
   *
   * @param input - Validated login form values.
   * @returns The access token and the user.
   * @throws ApiError, for example 401 `INVALID_CREDENTIALS`, 429 `RATE_LIMITED`.
   */
  login(input: LoginRequest): Promise<AuthResponse> {
    return this.clients.authHttp.request(
      { method: "POST", path: "/auth/login", body: input },
      AuthResponseSchema,
    );
  }

  /**
   * Revokes the session's refresh token and clears its cookie.
   *
   * @returns Resolves when the server confirms (204).
   * @throws ApiError on network or server failure; callers still sign out locally.
   */
  logout(): Promise<void> {
    return this.clients.authHttp.send({ method: "POST", path: "/auth/logout" });
  }

  /**
   * Reads the signed-in user's profile.
   *
   * @returns The user.
   * @throws ApiError, for example 401 `UNAUTHENTICATED`.
   */
  me(): Promise<UserDto> {
    return this.clients.http.request({ method: "GET", path: "/auth/me" }, UserDtoSchema);
  }
}
