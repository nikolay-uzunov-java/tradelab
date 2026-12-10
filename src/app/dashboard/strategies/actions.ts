'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { FormFeedback } from '@/lib/auth-input';
import { isStrategyId, parseDefinition, strategyPath } from '@/lib/strategies';
import { requireUser } from '@/lib/supabase/server';

function errorMessage(code: string | undefined) {
  if (code === 'TL001') return 'This strategy changed in another tab. Open the latest version before saving again.';
  if (code === 'TL002') return 'Restore this strategy before editing it.';
  return 'Could not save this strategy. Check your access and try again.';
}

export async function publishStrategy(id: string, expected: number, _state: FormFeedback, form: FormData): Promise<FormFeedback> {
  const client = await requireUser();
  if (!isStrategyId(id) || !Number.isInteger(expected) || expected < 0 || expected > 2147483647) {
    return { message: 'Invalid strategy.' };
  }

  let definition;
  try {
    definition = parseDefinition(form);
  } catch (error) {
    return { message: error instanceof Error ? error.message : 'Check the strategy definition.' };
  }

  const { data, error } = await client.rpc('save_strategy', {
    p_id: id, p_expected: expected, p_name: definition.name,
    p_description: definition.description, p_rules: definition.rules,
  });
  if (error || data !== id) return { message: errorMessage(error?.code) };

  revalidatePath(strategyPath);
  redirect(strategyPath + '/' + id + '?notice=saved');
}

export async function manageStrategy(id: string, version: number, duplicateId: string, _state: FormFeedback, form: FormData): Promise<FormFeedback> {
  const client = await requireUser();
  const operation = form.get('operation');
  if (!isStrategyId(id)) return { message: 'Invalid strategy.' };

  let destination = id;
  let notice: string;
  if (operation === 'duplicate') {
    if (!isStrategyId(duplicateId) || !Number.isInteger(version) || version < 1 || version > 2147483647) {
      return { message: 'Invalid strategy version.' };
    }
    const { data, error } = await client.rpc('duplicate_strategy', {
      p_source: id, p_version: version, p_target: duplicateId,
    });
    if (error || data !== duplicateId) return { message: 'Could not duplicate this strategy.' };
    destination = duplicateId;
    notice = 'duplicated';
  } else if (operation === 'archive' || operation === 'restore') {
    const { data, error } = await client.rpc('set_strategy_archived', {
      p_id: id, p_archived: operation === 'archive',
    });
    if (error || data !== id) return { message: 'Could not change the strategy status.' };
    notice = operation === 'archive' ? 'archived' : 'restored';
  } else {
    return { message: 'Choose a strategy action.' };
  }

  revalidatePath(strategyPath);
  redirect(strategyPath + '/' + destination + '?notice=' + notice);
}
