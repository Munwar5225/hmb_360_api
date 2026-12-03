import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AppConfigService } from '../config/app-config.service';
import { BearerTokenGuard } from './guards/bearer-token.guard';
import { TOKEN_VERIFIER_PORT, type TokenVerifierPort } from './ports/token-verifier.port';
import { AcceptAnyTokenStrategy } from './strategies/accept-any-token.strategy';

@Global()
@Module({
  providers: [
    AcceptAnyTokenStrategy,
    {
      provide: TOKEN_VERIFIER_PORT,
      inject: [AppConfigService, AcceptAnyTokenStrategy],
      useFactory: (
        config: AppConfigService,
        acceptAnyToken: AcceptAnyTokenStrategy,
      ): TokenVerifierPort => {
        if (config.authMode === 'accept_any_token') {
          return acceptAnyToken;
        }
        // Production swap point: return new JwtVerifyStrategy(config) when AUTH_MODE=jwt is enabled.
        throw new Error(
          `AUTH_MODE="${config.authMode}" requires a configured JwtVerifyStrategy provider.`,
        );
      },
    },
    BearerTokenGuard,
    {
      provide: APP_GUARD,
      useExisting: BearerTokenGuard,
    },
  ],
  exports: [TOKEN_VERIFIER_PORT, BearerTokenGuard],
})
export class AuthModule {}
