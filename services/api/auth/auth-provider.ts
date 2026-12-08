interface VerifiedIdentity {
  provider: string;
  subject: string;
}

export abstract class AuthProvider {
  abstract verify(credential: unknown): Promise<VerifiedIdentity | null>;
}

const dynamicDemoMember = /^demo-user-[a-z0-9_-]{1,36}$/;

export class MockAuthProvider extends AuthProvider {
  async verify(credential: unknown): Promise<VerifiedIdentity | null> {
    if (
      credential === 'demo-a'
      || credential === 'demo-b'
      || credential === 'demo-c'
      || credential === 'demo-support'
      || credential === 'demo-editor'
      || credential === 'demo-operator'
      || (typeof credential === 'string' && dynamicDemoMember.test(credential))
    ) {
      return { provider: 'mock', subject: credential };
    }
    return null;
  }
}
