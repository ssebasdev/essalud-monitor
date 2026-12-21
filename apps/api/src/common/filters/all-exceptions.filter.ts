import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

/**
 * Normaliza todas las respuestas de error a { statusCode, message }.
 * Los errores no controlados nunca exponen detalles internos al cliente.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      response.status(status).json({
        statusCode: status,
        message: this.extractMessage(body, exception.message),
      });
      return;
    }

    const clientErrorStatus = this.extractClientErrorStatus(exception);
    if (clientErrorStatus !== null) {
      response.status(clientErrorStatus).json({
        statusCode: clientErrorStatus,
        message:
          clientErrorStatus === HttpStatus.PAYLOAD_TOO_LARGE
            ? 'El cuerpo de la solicitud es demasiado grande.'
            : 'Solicitud inválida.',
      });
      return;
    }

    const detail =
      exception instanceof Error ? exception.stack ?? exception.message : '';
    this.logger.error('Error no controlado durante la petición', detail);

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Error interno del servidor.',
    });
  }

  private extractClientErrorStatus(exception: unknown): number | null {
    if (typeof exception !== 'object' || exception === null) {
      return null;
    }
    const candidate = exception as { status?: unknown; statusCode?: unknown };
    const status =
      typeof candidate.status === 'number'
        ? candidate.status
        : typeof candidate.statusCode === 'number'
          ? candidate.statusCode
          : null;
    if (status !== null && status >= 400 && status < 500) {
      return status;
    }
    return null;
  }

  private extractMessage(body: string | object, fallback: string): string {
    if (typeof body === 'string') {
      return body;
    }
    const candidate = body as { message?: unknown; error?: unknown };
    if (Array.isArray(candidate.message)) {
      return candidate.message.map((item) => String(item)).join('; ');
    }
    if (typeof candidate.message === 'string') {
      return candidate.message;
    }
    if (typeof candidate.error === 'string') {
      return candidate.error;
    }
    return fallback;
  }
}
