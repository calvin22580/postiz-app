// OURS: our fork's API routes. Registered with one line in app.module.ts.
// Same auth as upstream's signed-in routes (AuthMiddleware sets the org).
import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AuthMiddleware } from '@gitroom/backend/services/auth/auth.middleware';
import { BusinessProfileController } from '@gitroom/backend/ours/business.profile.controller';
import { BusinessProfileService } from '@gitroom/nestjs-libraries/ours/profile/business.profile.service';
import { BusinessProfileRepository } from '@gitroom/nestjs-libraries/ours/profile/business.profile.repository';
import { AiUsageService } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { AiUsageRepository } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.repository';
import { CaptionsController } from '@gitroom/backend/ours/captions.controller';
import { CaptionService } from '@gitroom/nestjs-libraries/ours/captions/caption.service';
import { CaptionRepository } from '@gitroom/nestjs-libraries/ours/captions/caption.repository';
import { WebsiteCrawler } from '@gitroom/nestjs-libraries/ours/crawler/website.crawler';
import { BrandKitController } from '@gitroom/backend/ours/brand.kit.controller';
import { BrandMemoryController } from '@gitroom/backend/ours/brand.memory.controller';
import { GraphicService } from '@gitroom/nestjs-libraries/ours/graphics/graphic.service';
import { BrandKitRepository } from '@gitroom/nestjs-libraries/ours/graphics/brand.kit.repository';
import { SeasonalController } from '@gitroom/backend/ours/seasonal.controller';
import { SeasonalService } from '@gitroom/nestjs-libraries/ours/seasonal/seasonal.service';
import { SeasonalRepository } from '@gitroom/nestjs-libraries/ours/seasonal/seasonal.repository';
import { PlanController } from '@gitroom/backend/ours/plan.controller';
import { StripeWebhookController } from '@gitroom/backend/ours/stripe.webhook.controller';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { ChannelLimitGuard } from '@gitroom/backend/ours/channel.limit.guard';
import { PerformanceController } from '@gitroom/backend/ours/performance.controller';
import { PerformanceService } from '@gitroom/nestjs-libraries/ours/performance/performance.service';
import { PerformanceRepository } from '@gitroom/nestjs-libraries/ours/performance/performance.repository';
import { DirectPostingGuard } from '@gitroom/backend/ours/direct.posting.guard';
import { CalendarPlanGuard } from '@gitroom/backend/ours/calendar.plan.guard';
import { ErasureService } from '@gitroom/nestjs-libraries/ours/erasure/erasure.service';
import { ErasureRepository } from '@gitroom/nestjs-libraries/ours/erasure/erasure.repository';
import { BrandSignalService } from '@gitroom/nestjs-libraries/ours/memory/brand.signal.service';
import { BrandSignalRepository } from '@gitroom/nestjs-libraries/ours/memory/brand.signal.repository';
import { BrandMemoryService } from '@gitroom/nestjs-libraries/ours/memory/brand.memory.service';
import { BrandMemoryRepository } from '@gitroom/nestjs-libraries/ours/memory/brand.memory.repository';
import { ErasureInterceptor } from '@gitroom/backend/ours/erasure.interceptor';
import { BlogPostsController } from '@gitroom/backend/ours/blog.posts.controller';
import { BlogPostService } from '@gitroom/nestjs-libraries/ours/blog/blog.post.service';
import { BlogPostRepository } from '@gitroom/nestjs-libraries/ours/blog/blog.post.repository';
import { SearchController } from '@gitroom/backend/ours/search.controller';
import { SearchService } from '@gitroom/nestjs-libraries/ours/search/search.service';
import { SearchRepository } from '@gitroom/nestjs-libraries/ours/search/search.repository';
import { ConnectorController } from '@gitroom/backend/ours/connector.controller';
import { ConnectorService } from '@gitroom/nestjs-libraries/ours/connector/connector.service';
import { ConnectorRepository } from '@gitroom/nestjs-libraries/ours/connector/connector.repository';
import { PhotosController } from '@gitroom/backend/ours/photos.controller';
import { PhotoService } from '@gitroom/nestjs-libraries/ours/photos/photo.service';
import { PhotoRepository } from '@gitroom/nestjs-libraries/ours/photos/photo.repository';
import { PhotoStorage } from '@gitroom/nestjs-libraries/ours/photos/photo.storage';
import { OwnerInviteAdminController, OwnerRegistrationController } from '@gitroom/backend/ours/owner-invite/owner.invite.controller';
import { OwnerInviteService } from '@gitroom/backend/ours/owner-invite/owner.invite.service';
import { OwnerInviteRepository } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.repository';
import { ownerInvitesOn } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.activation';

const authenticatedController = [
  BusinessProfileController,
  CaptionsController,
  BrandKitController,
  BrandMemoryController,
  SeasonalController,
  PlanController,
  PerformanceController,
  BlogPostsController,
  SearchController,
  ConnectorController,
  PhotosController,
  ...(ownerInvitesOn() ? [OwnerInviteAdminController] : []),
];

// No sign-in: callers prove who they are another way (Stripe signs its
// webhooks)
const publicController = [
  StripeWebhookController,
  ...(ownerInvitesOn() ? [OwnerRegistrationController] : []),
];

@Module({
  imports: [],
  controllers: [...authenticatedController, ...publicController],
  providers: [
    ...(ownerInvitesOn() ? [OwnerInviteService, OwnerInviteRepository] : []),
    BusinessProfileService,
    BusinessProfileRepository,
    AiUsageService,
    AiUsageRepository,
    WebsiteCrawler,
    CaptionService,
    CaptionRepository,
    GraphicService,
    BrandKitRepository,
    SeasonalService,
    SeasonalRepository,
    PlanService,
    PlanRepository,
    PerformanceService,
    PerformanceRepository,
    ErasureService,
    ErasureRepository,
    BrandSignalService,
    BrandSignalRepository,
    BrandMemoryService,
    BrandMemoryRepository,
    BlogPostService,
    BlogPostRepository,
    SearchService,
    SearchRepository,
    // the assistant connector (MCP): its screen, and its tools (start.connector.ts)
    ConnectorService,
    ConnectorRepository,
    PhotoService,
    PhotoRepository,
    PhotoStorage,
    // Milestone 7: our plan's channel limit on upstream's "add a channel"
    // routes (global, so upstream's modules need no change)
    {
      provide: APP_GUARD,
      useClass: ChannelLimitGuard,
    },
    // Milestone 8: posts reach a platform only through the owner's approval
    // (public API routes that schedule an existing post)
    {
      provide: APP_GUARD,
      useClass: DirectPostingGuard,
    },
    // OURS (2026-12-12): no new calendar schedules after the plan ends
    {
      provide: APP_GUARD,
      useClass: CalendarPlanGuard,
    },
    // Pre-launch: erase the data upstream only marks as deleted, straight
    // after an account is deleted or a channel disconnected
    {
      provide: APP_INTERCEPTOR,
      useClass: ErasureInterceptor,
    },
  ],
})
export class OursModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(AuthMiddleware).forRoutes(...authenticatedController);
  }
}
