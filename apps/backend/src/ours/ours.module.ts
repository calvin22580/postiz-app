// OURS: our fork's API routes. Registered with one line in app.module.ts.
// Same auth as upstream's signed-in routes (AuthMiddleware sets the org).
import { Global, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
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
import { AutumnWebhookController } from '@gitroom/backend/ours/autumn.webhook.controller';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { ChannelLimitGuard } from '@gitroom/backend/ours/channel.limit.guard';
import { PerformanceController } from '@gitroom/backend/ours/performance.controller';
import { PerformanceService } from '@gitroom/nestjs-libraries/ours/performance/performance.service';
import { PerformanceRepository } from '@gitroom/nestjs-libraries/ours/performance/performance.repository';
import { DirectPostingGuard } from '@gitroom/backend/ours/direct.posting.guard';
import { CalendarPlanGuard } from '@gitroom/backend/ours/calendar.plan.guard';
import { TrialOnlyCheckoutGuard } from '@gitroom/backend/ours/trial.only.checkout.guard';
import { OpenAiHelpersGuard } from '@gitroom/backend/ours/openai.helpers.guard';
import { TeamInvitesGuard } from '@gitroom/backend/ours/team.invites.guard';
import { TeamRolesGuard } from '@gitroom/backend/ours/team.roles.guard';
import { DeveloperAppsGuard } from '@gitroom/backend/ours/developer.apps.guard';
import { JoinTeamController, TeamInvitesController } from '@gitroom/backend/ours/team.invite.controller';
import { TeamInviteService } from '@gitroom/nestjs-libraries/ours/team/team.invite.service';
import { TeamInviteRepository } from '@gitroom/nestjs-libraries/ours/team/team.invite.repository';
import { UnfinishedChannelController } from '@gitroom/backend/ours/unfinished.channel.controller';
import { UnfinishedChannelService } from '@gitroom/nestjs-libraries/ours/channels/unfinished.channel.service';
import { UnfinishedChannelRepository } from '@gitroom/nestjs-libraries/ours/channels/unfinished.channel.repository';
import { ChargedPostsRepository } from '@gitroom/nestjs-libraries/ours/plans/charged.posts.repository';
import { ChargedPostsService } from '@gitroom/nestjs-libraries/ours/plans/charged.posts.service';
import { CalendarService } from '@gitroom/nestjs-libraries/ours/plans/calendar.service';
import { CalendarRepository } from '@gitroom/nestjs-libraries/ours/plans/calendar.repository';
import { ErasureService } from '@gitroom/nestjs-libraries/ours/erasure/erasure.service';
import { ErasureRepository } from '@gitroom/nestjs-libraries/ours/erasure/erasure.repository';
import { AutumnCustomers } from '@gitroom/nestjs-libraries/ours/plans/autumn/customers';
import { AutumnNotices } from '@gitroom/nestjs-libraries/ours/plans/autumn/notices';
import { AutumnOutbox } from '@gitroom/nestjs-libraries/ours/plans/autumn/outbox';
import { AutumnRepository } from '@gitroom/nestjs-libraries/ours/plans/autumn/autumn.repository';
import { AutumnSubscription } from '@gitroom/nestjs-libraries/ours/plans/autumn/subscription';
import { AutumnWebhooks } from '@gitroom/nestjs-libraries/ours/plans/autumn/webhooks';
import { AutumnReversals } from '@gitroom/nestjs-libraries/ours/plans/autumn/reversals';
import { BrandSignalService } from '@gitroom/nestjs-libraries/ours/memory/brand.signal.service';
import { BrandSignalRepository } from '@gitroom/nestjs-libraries/ours/memory/brand.signal.repository';
import { BrandMemoryService } from '@gitroom/nestjs-libraries/ours/memory/brand.memory.service';
import { BrandMemoryRepository } from '@gitroom/nestjs-libraries/ours/memory/brand.memory.repository';
import { FirstWeekController, StopRemindersController } from '@gitroom/backend/ours/first.week.controller';
import { FirstWeekEmails } from '@gitroom/nestjs-libraries/ours/first-week/first.week.emails';
import { FirstWeekRepository } from '@gitroom/nestjs-libraries/ours/first-week/first.week.repository';
import { FirstWeekService } from '@gitroom/nestjs-libraries/ours/first-week/first.week.service';
import { ErasureInterceptor } from '@gitroom/backend/ours/erasure.interceptor';
import { BlogPostsController } from '@gitroom/backend/ours/blog.posts.controller';
import { BlogPostService } from '@gitroom/nestjs-libraries/ours/blog/blog.post.service';
import { BlogPostRepository } from '@gitroom/nestjs-libraries/ours/blog/blog.post.repository';
import { LinkPageController, PublicLinkPageController } from '@gitroom/backend/ours/link.page.controller';
import { LinkPageService } from '@gitroom/nestjs-libraries/ours/link-page/link.page.service';
import { LinkPageRepository } from '@gitroom/nestjs-libraries/ours/link-page/link.page.repository';
import { PictureLinkController } from '@gitroom/backend/ours/picture.link.controller';
import { PictureLinkService } from '@gitroom/nestjs-libraries/ours/media/picture.link.service';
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
import { ManyPostsController } from '@gitroom/backend/ours/many.posts.controller';
import { ManyPostsService } from '@gitroom/nestjs-libraries/ours/many-posts/many.posts.service';
import { ManyPostsRepository } from '@gitroom/nestjs-libraries/ours/many-posts/many.posts.repository';
import { PhotoPostsController } from '@gitroom/backend/ours/photo.posts.controller';
import { PhotoPostsService } from '@gitroom/nestjs-libraries/ours/photo-posts/photo.posts.service';
import { PhotoPostsRepository } from '@gitroom/nestjs-libraries/ours/photo-posts/photo.posts.repository';
import { OwnerInviteAdminController, OwnerRegistrationController } from '@gitroom/backend/ours/owner-invite/owner.invite.controller';
import { OwnerInviteService } from '@gitroom/backend/ours/owner-invite/owner.invite.service';
import { OwnerInviteRepository } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.repository';
import { ownerInvitesOn, publicTrialsOn } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.activation';
import { TrialSignupController } from '@gitroom/backend/ours/trial-signup/trial.signup.controller';
import { TrialSignupService } from '@gitroom/backend/ours/trial-signup/trial.signup.service';
import { TrialSignupRepository } from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.repository';
import { RecoveryLimitService } from '@gitroom/nestjs-libraries/ours/trial-signup/recovery.limit.service';
import { TrialRecoveryInterceptor } from '@gitroom/backend/ours/trial-signup/trial.recovery.interceptor';
import { LoginLimitInterceptor } from '@gitroom/backend/ours/sign-in/login.limit.interceptor';
import { LoginLimitService } from '@gitroom/nestjs-libraries/ours/sign-in/login.limit.service';
import { LoginLimitRepository } from '@gitroom/nestjs-libraries/ours/sign-in/login.limit.repository';
import { ResetPasswordRuleInterceptor } from '@gitroom/backend/ours/sign-in/reset.password.interceptor';
import { AccountNoticesInterceptor } from '@gitroom/backend/ours/account-notices/account.notices.interceptor';
import { AccountNoticesRepository } from '@gitroom/nestjs-libraries/ours/account-notices/account.notices.repository';
import { AccountNoticesService } from '@gitroom/nestjs-libraries/ours/account-notices/account.notices.service';
import { ClientRegistrationInterceptor } from '@gitroom/backend/ours/oauth/client.registration.interceptor';
import { ClientRegistrationLimitRepository, ClientRegistrationLimitService } from '@gitroom/nestjs-libraries/ours/oauth/client.registration.limit';
import { AdResultsController } from '@gitroom/backend/ours/ad.results.controller';
import { AdResultsService } from '@gitroom/nestjs-libraries/ours/ad-results/ad.results.service';
import { AdResultsRepository } from '@gitroom/nestjs-libraries/ours/ad-results/ad.results.repository';
import { HealthController } from '@gitroom/backend/ours/health.controller';
import { HealthService } from '@gitroom/nestjs-libraries/ours/health/health.service';
import { HealthRepository } from '@gitroom/nestjs-libraries/ours/health/health.repository';

const authenticatedController = [
  BusinessProfileController,
  CaptionsController,
  BrandKitController,
  BrandMemoryController,
  SeasonalController,
  PlanController,
  PerformanceController,
  BlogPostsController,
  LinkPageController,
  PictureLinkController,
  SearchController,
  ConnectorController,
  FirstWeekController,
  PhotosController,
  ManyPostsController,
  PhotoPostsController,
  TeamInvitesController,
  UnfinishedChannelController,
  AdResultsController,
  ...(ownerInvitesOn() ? [OwnerInviteAdminController] : []),
];

// No sign-in: callers prove who they are another way (Stripe and Autumn sign
// their webhooks, a reminder's stop link carries our own signature, a team
// invitation has its own secret), are kept from visitors by our Worker
// (health), or are for everyone (a business's link page)
const publicController = [
  StripeWebhookController,
  AutumnWebhookController,
  HealthController,
  StopRemindersController,
  JoinTeamController,
  PublicLinkPageController,
  ...(ownerInvitesOn() ? [OwnerRegistrationController] : []),
  ...(publicTrialsOn() ? [TrialSignupController] : []),
];

@Global()
@Module({
  imports: [],
  exports: [CalendarService],
  controllers: [...authenticatedController, ...publicController],
  providers: [
    ...(ownerInvitesOn() ? [OwnerInviteService, OwnerInviteRepository] : []),
    ...(publicTrialsOn() ? [TrialSignupService] : []),
    TrialSignupRepository,
    RecoveryLimitService,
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
    // PlanRepository comes from DatabaseModule (12/12/2026), which shares it
    // with UsersService for account closure
    CalendarService,
    CalendarRepository,
    ChargedPostsService,
    ChargedPostsRepository,
    PerformanceService,
    PerformanceRepository,
    ErasureService,
    ErasureRepository,
    // Autumn billing (OURS_BILLING_MODE=autumn): customers, the local plan
    // copy and the usage outbox. Idle in every other mode.
    AutumnCustomers,
    AutumnNotices,
    AutumnOutbox,
    AutumnRepository,
    AutumnSubscription,
    AutumnWebhooks,
    AutumnReversals,
    // The guided first week of a new sign-up. Off without OURS_FIRST_WEEK_FROM.
    FirstWeekService,
    FirstWeekEmails,
    FirstWeekRepository,
    BrandSignalService,
    BrandSignalRepository,
    BrandMemoryService,
    BrandMemoryRepository,
    BlogPostService,
    BlogPostRepository,
    // one public page for a bio. Off without OURS_LINK_PAGE.
    LinkPageService,
    LinkPageRepository,
    // pictures from a web link. Off without OURS_PICTURE_LINKS.
    PictureLinkService,
    SearchService,
    SearchRepository,
    // the assistant connector (MCP): its screen, and its tools (start.connector.ts)
    ConnectorService,
    ConnectorRepository,
    PhotoService,
    PhotoRepository,
    PhotoStorage,
    // Many posts at once. Off unless OURS_MANY_POSTS=true
    ManyPostsService,
    ManyPostsRepository,
    // Photos into scheduled posts. Off unless OURS_PHOTO_POSTS=true
    PhotoPostsService,
    PhotoPostsRepository,
    // Inviting people into a business. Off unless OURS_TEAM_INVITES=true
    TeamInviteService,
    TeamInviteRepository,
    // Removing a channel nobody finished connecting, whatever that setting says
    UnfinishedChannelService,
    UnfinishedChannelRepository,
    // Which adverts led to an account, a trial or a payment. Off without OpenAI's settings
    AdResultsService,
    AdResultsRepository,
    HealthService,
    HealthRepository,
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
    // OURS (2026-12-12): opt-in OURS_TRIAL_ONLY=true stops in-app upgrades and checkout POSTs
    {
      provide: APP_GUARD,
      useClass: TrialOnlyCheckoutGuard,
    },
    // OURS (2026-12-21): upstream's OpenAI helper routes answer 503 without
    // OPENAI_API_KEY instead of hanging or sending prompts with a dummy key
    {
      provide: APP_GUARD,
      useClass: OpenAiHelpersGuard,
    },
    // OURS (2026-12-24): upstream's own team invitations stay off; ours
    // replace them (ours/team/team.invites.ts)
    {
      provide: APP_GUARD,
      useClass: TeamInvitesGuard,
    },
    // OURS (2026-12-24): turning off and deleting channels is for the owner and
    // admins while team members are on
    {
      provide: APP_GUARD,
      useClass: TeamRolesGuard,
    },
    // OURS (2026-12-27): creating OAuth apps is one of the hidden developer tools
    {
      provide: APP_GUARD,
      useClass: DeveloperAppsGuard,
    },
    // Pre-launch: erase the data upstream only marks as deleted, straight
    // after an account is deleted or a channel disconnected
    {
      provide: APP_INTERCEPTOR,
      useClass: ErasureInterceptor,
    },
    // Upstream's password reset and activation resend are limited and
    // answer the same for every account, whether or not sign-up is open
    { provide: APP_INTERCEPTOR, useClass: TrialRecoveryInterceptor },
    // Upstream's email and password sign-in: attempts per account and per
    // network are limited, whether or not sign-up is open
    LoginLimitService,
    LoginLimitRepository,
    { provide: APP_INTERCEPTOR, useClass: LoginLimitInterceptor },
    // A new password set by upstream's reset follows the sign-up rule
    { provide: APP_INTERCEPTOR, useClass: ResetPasswordRuleInterceptor },
    // People are told by email when their password, channels or assistants
    // change, or their account is deleted
    AccountNoticesService,
    AccountNoticesRepository,
    { provide: APP_INTERCEPTOR, useClass: AccountNoticesInterceptor },
    // Upstream's public OAuth client registration (AI assistants connecting):
    // registrations per network and overall are limited, and their size capped
    ClientRegistrationLimitService,
    ClientRegistrationLimitRepository,
    { provide: APP_INTERCEPTOR, useClass: ClientRegistrationInterceptor },
  ],
})
export class OursModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(AuthMiddleware).forRoutes(...authenticatedController);
  }
}
