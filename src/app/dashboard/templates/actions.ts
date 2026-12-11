'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { FormFeedback } from '@/lib/auth-input';
import { requireUser } from '@/lib/supabase/server';
import { isStrategyId } from '@/lib/strategies';
import { readTemplate, templatesPath, type LoadedTemplate, type TradeTemplate } from '@/lib/templates';
import { journalPath } from '@/lib/trades';

function mutationError(code?: string) {
  if (code === 'TL004') return 'This template changed in another tab. Open the latest version before trying again.';
  if (code === 'TL005') return 'This request was already used. Reopen the form before trying again.';
  if (code === '23503' || code === '42501') return 'Check the account and exact strategy version and select rules from that version.';
  return 'Could not save this template. Check the entered details and try again.';
}

export type InlineTemplateFeedback = FormFeedback & { nextId?: string };

export async function saveTemplate(id: string, revision: number, request: string,
  _state: FormFeedback, form: FormData): Promise<FormFeedback> {
  const result = await persist(id, revision, request, form);
  if (!result.success) return result;
  redirect(templatesPath + '/' + id + '?saved=1');
}

async function persist(id: string, revision: number, request: string, form: FormData): Promise<FormFeedback> {
  const client = await requireUser();
  if (!isStrategyId(id) || !isStrategyId(request)) return { message: 'Invalid template request.' };
  let input;
  try {
    input = readTemplate(form);
  } catch (error) {
    return { message: error instanceof Error ? error.message : 'Check the template details.' };
  }
  const { data, error } = await client.rpc('mutate_trade_template', {
    p_id: id, p_expected: revision, p_request: request, p_input: input,
  });
  if (error || typeof data !== 'number') return { message: mutationError(error?.code) };
  revalidatePath(templatesPath);
  revalidatePath(journalPath + '/new');
  return { success: true, message: 'Template saved.' };
}

export async function saveTemplateInline(id: string, form: FormData): Promise<InlineTemplateFeedback> {
  const result = await persist(id, 0, id, form);
  return result.success ? { ...result, nextId: randomUUID() } : result;
}

export async function deleteTemplate(id: string, revision: number, request: string): Promise<FormFeedback> {
  const client = await requireUser();
  if (!isStrategyId(id) || !isStrategyId(request)) return { message: 'Invalid template request.' };
  const { data, error } = await client.rpc('mutate_trade_template', {
    p_id: id, p_expected: revision, p_request: request, p_input: null,
  });
  if (error || typeof data !== 'number') return { message: mutationError(error?.code) };
  revalidatePath(templatesPath);
  revalidatePath(journalPath + '/new');
  redirect(templatesPath + '?saved=deleted');
}

export async function loadTemplate(id: string): Promise<LoadedTemplate | null> {
  const client = await requireUser();
  if (!isStrategyId(id)) return null;
  const { data, error } = await client.rpc('load_trade_template', { p_id: id });
  return error ? null : data as LoadedTemplate | null;
}

export async function templateChoices(offset: number): Promise<TradeTemplate[] | null> {
  const client = await requireUser();
  if (!Number.isInteger(offset) || offset < 0 || offset > 2147483647) return null;
  const { data, error } = await client.rpc('search_trade_templates', { p_offset: offset });
  return error ? null : data as TradeTemplate[];
}