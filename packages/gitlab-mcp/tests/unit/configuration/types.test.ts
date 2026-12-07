import { AccountSettingsSchema } from '../../../src/configuration/types';
import { usableStoredRecord } from '../../../src/configuration/settings-store';
import { TOOL_GROUP_IDS } from '../../../src/configuration/groups';

// The security group was stored as `vulnerabilities`. Read as is, an account that turned it
// off would get it back, since no group has that id any more.
describe('stored security group', () => {
  it('reads a group saved as vulnerabilities as the security group', () => {
    expect(TOOL_GROUP_IDS.has('vulnerabilities')).toBe(false);
    const parsed = AccountSettingsSchema.parse({ disabledToolGroups: ['wiki', 'vulnerabilities'] });
    expect(parsed.disabledToolGroups).toEqual(['wiki', 'security']);
  });

  it('keeps one entry when both ids were saved', () => {
    const parsed = AccountSettingsSchema.parse({
      disabledToolGroups: ['security', 'vulnerabilities'],
    });
    expect(parsed.disabledToolGroups).toEqual(['security']);
  });

  it('applies when a stored record is read', () => {
    const record = usableStoredRecord({
      accountKey: 'token:https://gitlab.example.com',
      settings: { disabledToolGroups: ['vulnerabilities'] },
      version: 3,
      updatedAt: 1,
    });
    expect(record?.settings.disabledToolGroups).toEqual(['security']);
    expect(record?.version).toBe(3);
  });

  it('leaves other groups as they are', () => {
    const parsed = AccountSettingsSchema.parse({ disabledToolGroups: ['wiki', 'pipelines'] });
    expect(parsed.disabledToolGroups).toEqual(['wiki', 'pipelines']);
  });
});
