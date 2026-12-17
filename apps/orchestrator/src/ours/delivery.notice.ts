// OURS (2026-12-17): the frozen activity input cannot tell us if dispatch
// started or a receipt committed. Replace only the known Facebook failure.
export function deliveryNotice(subject: string, message: string, type: string) {
  if (type === 'fail' && subject === "We couldn't confirm your post on Facebook" &&
      message.startsWith("Your post was sent to Facebook, but we couldn't confirm it was published. Please check your ") &&
      message.endsWith(' account before posting again to avoid duplicates.')) {
    return {
      subject: 'Check your Facebook post',
      message: 'Check Calendar and the Facebook Page before posting again to avoid a duplicate.',
    };
  }
  return { subject, message };
}
