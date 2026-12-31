// OURS (2026-12-27): a link page that isn't there, isn't online or was taken down.
export default function NotFound() {
  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-[12px] px-[24px] py-[20vh]">
      <h1 className="text-[24px] font-[700]">This page isn’t online</h1>
      <p className="text-[17px] leading-[1.5]">Try searching for the business by name instead.</p>
    </main>
  );
}
