import { cp, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FullResult, Reporter, TestCase, TestResult, TestStep } from '@playwright/test/reporter';

const directory = 'playwright-report/safe';
const encode = (value: string) => value.replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);

type Entry = { title: string; status: string; duration: number; source?: string; evidence?: string };

export default class SafeReporter implements Reporter {
  private entries: Entry[] = [];
  private steps = new Map<TestResult, { category: string; duration: number; failed: boolean }[]>();
  private screenshots: { source: string; filename: string }[] = [];

  onStepEnd(_test: TestCase, result: TestResult, step: TestStep) {
    if (!this.steps.has(result)) this.steps.set(result, []);
    // Playwright step titles may contain locator values or credentials.
    this.steps.get(result)?.push({ category: step.category, duration: step.duration, failed: Boolean(step.error) });
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const title = test.titlePath().filter(Boolean).join(' / ');
    const source = result.errors[0]?.location ?? (result.status === 'passed' ? undefined : test.location);
    const label = source ? source.file.split(/[\\/]/).at(-1) + ':' + source.line : undefined;
    const status = result.status;
    const entry: Entry = { title, status, duration: result.duration, source: label };
    if (status !== 'passed' && status !== 'skipped') {
      entry.evidence = 'failure-' + test.parent.project()?.name + '-' + (this.entries.length + 1);
      const screenshot = result.attachments.find((attachment) => attachment.name === 'masked-page' && attachment.path);
      if (screenshot?.path) this.screenshots.push({ source: screenshot.path, filename: entry.evidence + '.png' });
    }
    this.entries.push(entry);
    console.log(status + ' ' + title + ' (' + result.duration + 'ms)' + (label ? ' at ' + label : ''));
  }

  async onEnd(result: FullResult) {
    const project = this.entries[0]?.title.split(' / ')[0];
    const suite = project === 'integration' || project === 'session' ? project : 'e2e';
    const target = join(directory, suite);
    await mkdir(target, { recursive: true });
    const trace = [...this.steps.values()];
    await writeFile(join(target, 'step-trace.json'), JSON.stringify(this.entries.map((entry, index) => ({
      ...entry, steps: trace[index] ?? [],
    })), null, 2));
    for (const screenshot of this.screenshots) await cp(screenshot.source, join(target, screenshot.filename));
    const rows = this.entries.map((entry) => '<li>' + encode(entry.title) + ' — ' + encode(entry.status) +
      ' (' + entry.duration + 'ms)' + (entry.source ? ' · ' + encode(entry.source) : '') +
      (this.screenshots.some((item) => item.filename === entry.evidence + '.png') ?
        ' · <a href="' + entry.evidence + '.png">Masked screenshot</a>' : '') + '</li>').join('');
    await writeFile(join(target, 'index.html'), '<!doctype html><meta charset="utf-8"><title>TradeLab test report</title>' +
      '<h1>TradeLab ' + encode(suite) + ' tests</h1><p>' + encode(result.status) + '</p><ul>' + rows +
      '</ul><a href="step-trace.json">Sanitized step trace</a>');
    const count = (status: string) => this.entries.filter((entry) => entry.status === status).length;
    console.log('Passed: ' + count('passed') + ', failed: ' +
      (count('failed') + count('timedOut') + count('interrupted')) + ', skipped: ' + count('skipped') +
      '; elapsed ' + (result.duration / 1000).toFixed(1) + 's.');
  }

  printsToStdio() { return true; }
}
