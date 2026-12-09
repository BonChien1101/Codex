import 'reflect-metadata';

import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';

import { AffiliateReconciliationService } from './affiliate/affiliate-reconciliation.service';
import { AffiliateController } from './affiliate/affiliate.controller';
import { AffiliateProvider, MockAffiliateProvider } from './affiliate/affiliate-provider';
import { AffiliateService } from './affiliate/affiliate.service';
import { AssistantController } from './assistant/assistant.controller';
import { AssistantService } from './assistant/assistant.service';
import { MockAiProvider } from './assistant/mock-ai-provider';
import { AccountController } from './auth/account.controller';
import { AuthController } from './auth/auth.controller';
import { AuthProvider, MockAuthProvider } from './auth/auth-provider';
import { AuthService } from './auth/auth.service';
import { SessionGuard } from './auth/session.guard';
import { CommunityController } from './community/community.controller';
import { CommunityService } from './community/community.service';
import { ModerationController } from './community/moderation.controller';
import { ComplaintsController } from './complaints/complaints.controller';
import { ComplaintsService } from './complaints/complaints.service';
import { Database } from './database';
import { AdminDealsController } from './deals/admin-deals.controller';
import { AdminDealsService } from './deals/admin-deals.service';
import { HomeController } from './home.controller';
import { LoyaltyClock } from './loyalty/campaign-time';
import { CommunityMissionsController } from './loyalty/community-missions.controller';
import { CommunityMissionsService } from './loyalty/community-missions.service';
import { DailyMissionsService } from './loyalty/daily-missions.service';
import { DealSharesController } from './loyalty/deal-shares.controller';
import { DealSharesService } from './loyalty/deal-shares.service';
import { LoyaltyController } from './loyalty/loyalty.controller';
import { LoyaltyService } from './loyalty/loyalty.service';
import { MockRewardEventProvider } from './loyalty/mock-reward-event-provider';
import { ReferralsController } from './loyalty/referrals.controller';
import { ReferralsService } from './loyalty/referrals.service';
import { RewardEventsController } from './loyalty/reward-events.controller';
import { RewardEventsService } from './loyalty/reward-events.service';
import { MockPushProvider } from './notifications/mock-push-provider';
import { NotificationsController } from './notifications/notifications.controller';
import { NotificationsService } from './notifications/notifications.service';
import { SaleRemindersController } from './notifications/sale-reminders.controller';
import { SaleRemindersService } from './notifications/sale-reminders.service';
import { AdminOperationsController } from './operations/admin-operations.controller';
import { AdminOperationsService } from './operations/admin-operations.service';
import { PointsWalletService } from './points-wallet.service';
import { MockPriceProvider } from './prices/mock-price-provider';
import { PriceComparisonController } from './prices/price-comparison.controller';
import { PriceComparisonService } from './prices/price-comparison.service';
import { AdminReconciliationController } from './reconciliation/admin-reconciliation.controller';
import { AdminReconciliationService } from './reconciliation/admin-reconciliation.service';
import { AdminRewardsController } from './rewards/admin-rewards.controller';
import { AdminRewardsService } from './rewards/admin-rewards.service';
import { MockSupplier } from './rewards/mock-supplier';
import { RewardsController } from './rewards/rewards.controller';
import { RewardsService } from './rewards/rewards.service';
import { SmokeController } from './smoke.controller';
import { SmokeService } from './smoke.service';

const mockAuthEnabled = process.env.NOTI_AUTH_PROVIDER === 'mock';

@Module({
  controllers: [
    HomeController,
    SmokeController,
    PriceComparisonController,
    AssistantController,
    ...(mockAuthEnabled
      ? [
          AuthController,
          AccountController,
          AffiliateController,
          RewardsController,
          ComplaintsController,
          CommunityController,
          ModerationController,
          AdminDealsController,
          AdminReconciliationController,
          AdminRewardsController,
          AdminOperationsController,
          NotificationsController,
          SaleRemindersController,
          LoyaltyController,
          CommunityMissionsController,
          ReferralsController,
          DealSharesController,
          RewardEventsController,
        ]
      : []),
  ],
  providers: [
    Database,
    LoyaltyClock,
    SmokeService,
    MockPriceProvider,
    PriceComparisonService,
    SaleRemindersService,
    MockAiProvider,
    AssistantService,
    ...(mockAuthEnabled
      ? [
          AuthService,
          { provide: AuthProvider, useClass: MockAuthProvider },
          AffiliateService,
          AffiliateReconciliationService,
          { provide: AffiliateProvider, useClass: MockAffiliateProvider },
          PointsWalletService,
          MockSupplier,
          RewardsService,
          SessionGuard,
          ComplaintsService,
          CommunityService,
          AdminDealsService,
          AdminReconciliationService,
          AdminRewardsService,
          AdminOperationsService,
          NotificationsService,
          MockPushProvider,
          LoyaltyService,
          DailyMissionsService,
          CommunityMissionsService,
          ReferralsService,
          DealSharesService,
          MockRewardEventProvider,
          RewardEventsService,
        ]
      : []),
  ],
})
class AppModule {}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const extraOrigins = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  app.enableCors({
    origin: (origin, callback) => {
      if (
        !origin ||
        /^http:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/.test(
          origin,
        ) ||
        /^https:\/\/[a-z0-9-]+\.onrender\.com$/i.test(origin) ||
        extraOrigins.includes(origin)
      ) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
  });
  const webAssets = join(__dirname, '../../../apps/web');
  if (existsSync(join(webAssets, 'index.html'))) {
    app.useStaticAssets(webAssets, { prefix: '/app/' });
  }
  app.enableShutdownHooks();
  const port = Number(process.env.PORT) || 3000;
  await app.listen(port, '0.0.0.0');
}

bootstrap().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
