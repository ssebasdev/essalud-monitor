import { Global, Module } from '@nestjs/common';
import { PasswordService } from './password.service';
import { TokenEncryptionService } from './token-encryption.service';

@Global()
@Module({
  providers: [PasswordService, TokenEncryptionService],
  exports: [PasswordService, TokenEncryptionService],
})
export class SecurityModule {}
