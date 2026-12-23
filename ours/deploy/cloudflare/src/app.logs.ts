// OURS (2026-12-23): copies the app's own logs into the Worker's. Cloudflare
// has kept nothing the container printed since it moved to the EU jurisdiction
// (checked on live on 22 and 23/12/2026, with observability on), but it does
// keep what the Durable Object beside it logs. pm2 writes each app's output to a file, and the Durable
// Object asks for the lines added since it last asked.

// Cloudflare keeps 256 KB of logs per call, and there are up to 7 files. More
// than this from one file, with the app's name on each line, loses the oldest.
const MOST = 30_000;
// The script is ended first, so that two don't run at once and copy a line twice.
const SCRIPT_SECONDS = 60;
const GIVE_UP_MS = 90 * 1000;

// How far each file was read is kept in the container, so it goes with it.
export const newLines = (dir = '/root/.pm2/logs', sentDir = '/tmp') => `
LC_ALL=C
cd '${dir}' 2>/dev/null || exit 0
for file in *.log; do
  [ -f "$file" ] || continue
  size=$(stat -c %s "$file")
  sent=$(cat '${sentDir}'/sent-"$file" 2>/dev/null || echo 0)
  [ "$size" -ge "$sent" ] || sent=0
  [ "$size" -gt "$sent" ] || continue
  name=\${file%.log}
  text=$(tail -c +$((sent + 1)) "$file" | head -c $((size - sent)) | sed -n "/./s/^/$name | /p" | tail -c ${MOST + 1})
  if [ \${#text} -ge ${MOST} ]; then
    echo "$name | (earlier lines left out)"
    text=\${text#*$'\\n'}
  fi
  printf '%s\\n' "$text"
  echo "$size" > '${sentDir}'/sent-"$file"
done`;

// Never fails: the app matters more than its logs. The caller may stop waiting
// sooner, and what arrives before this gives up is still logged.
export async function copyAppLogs(container: Container): Promise<void> {
  try {
    const { text, exitCode } = await Promise.race([
      read(container),
      scheduler.wait(GIVE_UP_MS).then(() => { throw new Error('No answer from the container'); }),
    ]);
    for (const line of text.split('\n')) if (line.trim()) console.log(line);
    if (exitCode !== 0) throw new Error(`The script ended with status ${exitCode}`);
  } catch (err) {
    // A container that has just stopped can't be asked.
    if (container.running) console.warn('Could not read the app logs', err);
  }
}

// Without the colours the app adds.
async function read(container: Container): Promise<{ text: string; exitCode: number }> {
  const process = await container.exec(
    ['timeout', '-k', '5', String(SCRIPT_SECONDS), 'bash', '-c', newLines()],
    { stderr: 'ignore' }
  );
  const { stdout, exitCode } = await process.output();
  return { text: new TextDecoder().decode(stdout).replace(/\x1b\[[0-9;]*m/g, ''), exitCode };
}
