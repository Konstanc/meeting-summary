import { Module } from "@nestjs/common";
import { AuthController } from "./auth/auth.controller";
import { AuthService } from "./auth/auth.service";
import { SessionGuard } from "./auth/session.guard";
import { SessionService } from "./auth/session.service";
import { AppConfigModule } from "./common/config/config.module";
import { DbModule } from "./db/db.module";
import { HealthController } from "./health/health.controller";
import { CredentialsService } from "./providers/credentials.service";
import { CryptoService } from "./providers/crypto.service";
import { KeyResolverService } from "./providers/key-resolver.service";
import { ProviderRegistryService } from "./providers/registry.service";
import { CacheService } from "./summaries/cache.service";
import { QuotaService } from "./summaries/quota.service";
import { SummariesController } from "./summaries/summaries.controller";
import { SummariesService } from "./summaries/summaries.service";
import { MeResponseService } from "./users/me-response.service";
import { UsersController } from "./users/users.controller";
import { UsersService } from "./users/users.service";

@Module({
  imports: [AppConfigModule, DbModule],
  controllers: [HealthController, AuthController, UsersController, SummariesController],
  providers: [
    AuthService,
    SessionService,
    SessionGuard,
    MeResponseService,
    UsersService,
    CryptoService,
    CredentialsService,
    ProviderRegistryService,
    KeyResolverService,
    CacheService,
    QuotaService,
    SummariesService,
  ],
})
export class AppModule {}
