// Hierarquia de exceções de domínio mapeadas para respostas HTTP
export abstract class RepUpException extends Error {
  abstract readonly statusCode: number;
  readonly campos?: Record<string, string>;

  constructor(message: string, campos?: Record<string, string>) {
    super(message);
    this.name = new.target.name;
    this.campos = campos;
  }
}

export class ValidationException extends RepUpException {
  readonly statusCode = 400;
}

export class UnauthorizedException extends RepUpException {
  readonly statusCode = 401;
}

export class ForbiddenException extends RepUpException {
  readonly statusCode = 403;
}

export class NotFoundException extends RepUpException {
  readonly statusCode = 404;
}

export class ConflictException extends RepUpException {
  readonly statusCode = 409;
}

export class RateLimitException extends RepUpException {
  readonly statusCode = 429;
}

export class ConfigurationException extends RepUpException {
  readonly statusCode = 500;
}
