import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findUser: vi.fn(),
  currentUser: vi.fn(),
  update: vi.fn(),
  deleteSessions: vi.fn(),
  deleteResets: vi.fn(),
  verify: vi.fn(),
  hash: vi.fn(),
  audit: vi.fn(),
}));
vi.mock('./db', () => ({
  db: { user: { findUniqueOrThrow: mocks.findUser } },
  transaction: (fn: any) => fn({
    user: { findUniqueOrThrow: mocks.currentUser, update: mocks.update },
    session: { deleteMany: mocks.deleteSessions },
    passwordReset: { deleteMany: mocks.deleteResets },
  }),
}));
vi.mock('argon2', () => ({
  default: { argon2id: 2, verify: mocks.verify, hash: mocks.hash },
}));
vi.mock('./ledger', () => ({ audit: mocks.audit }));
import { AccountController } from './auth';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.verify.mockResolvedValue(true);
  mocks.hash.mockResolvedValue('new-hash');
  mocks.findUser.mockResolvedValue({
    id: 'user', active: true, passwordHash: 'original-hash', mustChangePassword: false,
  });
});

it('does not overwrite a password replaced while Argon2 was running', async () => {
  mocks.currentUser.mockResolvedValue({ active: true, passwordHash: 'concurrent-hash' });
  await expect(new AccountController().change(
    { actor: { id: 'race-user' } },
    { current: 'Old-password-123!', password: 'New-password-123!' },
  )).rejects.toThrow('A conta foi alterada');
  expect(mocks.update).not.toHaveBeenCalled();
  expect(mocks.deleteSessions).not.toHaveBeenCalled();
  expect(mocks.deleteResets).not.toHaveBeenCalled();
});

it('revokes recovery links and sessions when the password changes', async () => {
  mocks.currentUser.mockResolvedValue({ active: true, passwordHash: 'original-hash' });
  await new AccountController().change(
    { actor: { id: 'password-change-user' } },
    { current: 'Old-password-123!', password: 'New-password-123!' },
  );
  expect(mocks.update).toHaveBeenCalled();
  expect(mocks.deleteSessions).toHaveBeenCalledWith({ where: { userId: 'user' } });
  expect(mocks.deleteResets).toHaveBeenCalledWith({ where: { userId: 'user' } });
});

it('limits password guesses before expensive verification', async () => {
  mocks.verify.mockResolvedValue(false);
  const controller = new AccountController();
  const req = { actor: { id: 'throttled-user' } };
  const input = { current: 'Wrong-password-123!', password: 'New-password-123!' };
  for (let i = 0; i < 8; i++)
    await expect(controller.change(req, input)).rejects.toThrow('Senha atual incorreta');
  await expect(controller.change(req, input)).rejects.toMatchObject({ status: 429 });
  expect(mocks.verify).toHaveBeenCalledTimes(8);
  expect(mocks.hash).not.toHaveBeenCalled();
});
