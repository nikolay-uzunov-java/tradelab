import { expect, signIn, signOut, test } from '../support/browser';
import { emailLink, identity, localClient, testPassword } from '../support/local';

test('registration confirms email, supports visibility and rejects invalid credentials', async ({ page }) => {
  const credentials = identity('browser-signup');
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole('link', { name: 'Create an account' }).click();
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await page.getByLabel('Email').fill(credentials.email);
  const password = page.getByLabel('Password', { exact: true });
  await password.fill(credentials.password);
  await page.getByRole('button', { name: 'Show password', exact: true }).click();
  await expect(password).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide password', exact: true }).click();
  await expect(password).toHaveAttribute('type', 'password');
  await page.getByLabel('Confirm password', { exact: true }).fill(testPassword('wrong-fixture'));
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'The passwords do not match.' })).toBeVisible();
  await page.getByLabel('Email').fill(credentials.email);
  await password.fill(credentials.password);
  await page.getByLabel('Confirm password', { exact: true }).fill(credentials.password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('If registration can proceed', { exact: false })).toBeVisible();

  const link = await emailLink(credentials.email, 'email');
  await page.goto(link.href);
  await page.reload();
  await page.getByRole('button', { name: 'Confirm email' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  const authCookie = (await page.context().cookies()).find((cookie) => cookie.name.startsWith('sb-'));
  expect(Boolean(authCookie?.httpOnly && authCookie.secure && authCookie.sameSite === 'Lax')).toBe(true);
  await signOut(page);
  expect((await page.context().cookies()).some((cookie) => cookie.name.startsWith('sb-'))).toBe(false);
  await page.goto(link.href);
  await page.getByRole('button', { name: 'Confirm email' }).click();
  await expect(page.getByText('The confirmation link is invalid or expired.')).toBeVisible();

  await page.getByLabel('Email').fill(credentials.email);
  await page.getByLabel('Password', { exact: true }).fill(testPassword('incorrect-fixture'));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Could not sign in/)).toBeVisible();
  await signIn(page, credentials);
  await signOut(page);
});

test('password recovery and Settings change revoke ordinary refresh sessions', async ({ page, owner }) => {
  const secondSession = localClient();
  expect((await secondSession.auth.signInWithPassword(owner.credentials)).error?.code).toBeUndefined();
  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('heading', { name: 'Forgot password' })).toBeVisible();
  await page.getByLabel('Email').fill(owner.credentials.email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByText('If an account can receive', { exact: false })).toBeVisible();
  const link = await emailLink(owner.credentials.email, 'recovery');
  await page.goto(link.href);
  await page.reload();
  const recovered = testPassword('browser-recovery');
  await page.getByLabel('New password', { exact: true }).fill(recovered);
  await page.getByLabel('Confirm password', { exact: true }).fill(recovered);
  await page.getByRole('button', { name: 'Save new password' }).click();
  await expect(page.getByText('Your password was reset.', { exact: false })).toBeVisible();
  expect(Boolean((await secondSession.auth.refreshSession()).error)).toBe(true);
  for (const url of [link.href, '/reset-password?type=recovery&token_hash=invalid-fixture']) {
    await page.goto(url);
    await page.getByLabel('New password', { exact: true }).fill(recovered);
    await page.getByLabel('Confirm password', { exact: true }).fill(recovered);
    await page.getByRole('button', { name: 'Save new password' }).click();
    await expect(page.getByText('This reset link is invalid, expired or already used.', { exact: false })).toBeVisible();
  }

  await signIn(page, { ...owner.credentials, password: recovered });
  const thirdSession = localClient();
  expect((await thirdSession.auth.signInWithPassword({ ...owner.credentials, password: recovered })).error?.code).toBeUndefined();
  await page.getByRole('link', { name: 'Settings' }).click();
  const changed = testPassword('browser-change');
  for (const current of [testPassword('wrong-fixture'), recovered]) {
    await page.getByLabel('Current password', { exact: true }).fill(current);
    await page.getByLabel('New password', { exact: true }).fill(changed);
    await page.getByLabel('Confirm password', { exact: true }).fill(changed);
    await page.getByRole('button', { name: 'Save new password' }).click();
    if (current !== recovered) await expect(page.getByText('Could not verify your current password.', { exact: false })).toBeVisible();
  }
  await expect(page.getByText('Your password was changed.', { exact: false })).toBeVisible();
  expect(Boolean((await thirdSession.auth.refreshSession()).error)).toBe(true);
  await signIn(page, { ...owner.credentials, password: changed });
  await signOut(page);
});
