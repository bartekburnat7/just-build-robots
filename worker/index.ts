import { DurableObject } from 'cloudflare:workers';

const PORT = 8000;
const INACTIVITY_TIMEOUT_MS = 10 * 60 * 1000;

interface Env {
  DJANGO_CONTAINER: DurableObjectNamespace<DjangoContainer>;
  SECRET_KEY: string;
  DATABASE_URL: string;
  DJANGO_SETTINGS_MODULE: string;
  DEBUG: string;
  ALLOWED_HOSTS: string;
  CSRF_TRUSTED_ORIGINS: string;
  EMAIL_BACKEND?: string;
  EMAIL_HOST?: string;
  EMAIL_PORT?: string;
  EMAIL_HOST_USER?: string;
  EMAIL_HOST_PASSWORD?: string;
  EMAIL_USE_TLS?: string;
  EMAIL_USE_SSL?: string;
  DEFAULT_FROM_EMAIL?: string;
}

export class DjangoContainer extends DurableObject<Env> {
  private starting: Promise<void> | undefined;
  private monitoring: Promise<void> | undefined;

  async fetch(request: Request): Promise<Response> {
    this.starting ??= this.startAndWaitForPort().finally(() => {
      this.starting = undefined;
    });
    await this.starting;

    const url = new URL(request.url);
    const forwarded = new Request(`http://container${url.pathname}${url.search}`, request);
    forwarded.headers.delete('host');
    forwarded.headers.set('x-forwarded-host', url.host);
    forwarded.headers.set('x-forwarded-proto', url.protocol.slice(0, -1));

    return this.ctx.container!.getTcpPort(PORT).fetch(forwarded);
  }

  private async startAndWaitForPort(): Promise<void> {
    const container = this.ctx.container!;
    if (!container.running) {
      container.start({
        image: container.images.base,
        instance: 'lite',
        enableInternet: true,
        env: {
          SECRET_KEY: this.env.SECRET_KEY,
          DATABASE_URL: this.env.DATABASE_URL,
          DJANGO_SETTINGS_MODULE: this.env.DJANGO_SETTINGS_MODULE,
          DEBUG: this.env.DEBUG,
          ALLOWED_HOSTS: this.env.ALLOWED_HOSTS,
          CSRF_TRUSTED_ORIGINS: this.env.CSRF_TRUSTED_ORIGINS,
          EMAIL_BACKEND: this.env.EMAIL_BACKEND ?? 'django.core.mail.backends.console.EmailBackend',
          EMAIL_HOST: this.env.EMAIL_HOST ?? '',
          EMAIL_PORT: this.env.EMAIL_PORT ?? '587',
          EMAIL_HOST_USER: this.env.EMAIL_HOST_USER ?? '',
          EMAIL_HOST_PASSWORD: this.env.EMAIL_HOST_PASSWORD ?? '',
          EMAIL_USE_TLS: this.env.EMAIL_USE_TLS ?? 'True',
          EMAIL_USE_SSL: this.env.EMAIL_USE_SSL ?? 'False',
          DEFAULT_FROM_EMAIL: this.env.DEFAULT_FROM_EMAIL ?? 'noreply@example.com',
        },
      });
    }
    this.observeExit();

    await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
    const port = container.getTcpPort(PORT);
    let lastError: unknown;

    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        const response = await port.fetch('http://container/health/', {
          headers: {
            'x-forwarded-host': 'container',
            'x-forwarded-proto': 'https',
          },
          signal: AbortSignal.timeout(1000),
        });
        await response.body?.cancel();
        if (response.ok) {
          return;
        }
        lastError = new Error(`Container health check returned ${response.status}`);
      } catch (error) {
        lastError = error;
      }
      await scheduler.wait(200);
    }

    const errorMessage = lastError instanceof Error ? lastError.message : String(lastError);
    throw new Error(`Django container did not become ready on port 8000: ${errorMessage}`);
  }

  private observeExit(): void {
    if (this.monitoring) return;
    this.monitoring = this.ctx.container!
      .monitor()
      .then(() => console.log('Django container exited successfully'))
      .catch((error: unknown) => console.error('Django container failed:', error))
      .finally(() => {
        this.monitoring = undefined;
      });
    this.ctx.waitUntil(this.monitoring);
  }
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return env.DJANGO_CONTAINER.getByName('community-site').fetch(request);
  },
} satisfies ExportedHandler<Env>;
