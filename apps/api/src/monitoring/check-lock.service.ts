import { Injectable } from '@nestjs/common';

/**
 * Bloqueo global en proceso para comprobaciones manuales y del scheduler.
 * Garantiza que no haya dos ciclos consultando EsSalud a la vez.
 */
@Injectable()
export class CheckLockService {
  private locked = false;

  get isLocked(): boolean {
    return this.locked;
  }

  tryAcquire(): boolean {
    if (this.locked) {
      return false;
    }
    this.locked = true;
    return true;
  }

  release(): void {
    this.locked = false;
  }
}
