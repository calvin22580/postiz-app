// OURS (2026-12-23): what the owner sees once Settings has deleted their
// account (QA R21-007). What it says follows UsersService.deleteAccount: an
// owned business with no other owner is deleted with its channels and posts,
// and the post workflows skip a deleted post, so nothing scheduled goes out.
import { brand } from '@gitroom/frontend/ours/brand/brand';

export function AccountClosed() {
  return (
    <section
      aria-labelledby="account-closed-heading"
      data-testid="account-closed"
      className="flex w-full flex-col gap-2.5 text-white"
    >
      <h1 id="account-closed-heading" className="k-display text-[28px] sm:text-[32px] leading-[1.18] text-white">
        Your account is closed
      </h1>
      <p className="text-[15px] leading-[1.55] text-white/80">
        Your {brand.name} account has been deleted and you’ve been signed out on this device. The businesses you owned
        have been deleted with their channels and posts, so none of their scheduled posts will go out.
      </p>
      <p className="text-[15px] leading-[1.55] text-white/80">
        A business with another owner stays open for them. Other devices are signed out the next time they’re used.
      </p>
    </section>
  );
}
