import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import * as cookieParser from 'cookie-parser';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';

export function validateProductionDatabaseTarget(
  vercelEnvironment: string | undefined,
  databaseUrl: string | undefined,
): void {
  if (vercelEnvironment !== 'production') return;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL must be configured for the production clinic database.');
  }

  let database: URL;
  try {
    database = new URL(databaseUrl);
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL.');
  }
  if (!['postgres:', 'postgresql:'].includes(database.protocol)) {
    throw new Error('DATABASE_URL must use PostgreSQL.');
  }
  if (!/\.supabase\.(co|com|net)$/i.test(database.hostname)) {
    throw new Error('Production DATABASE_URL must point to the clinic Supabase project.');
  }
}

export function validateTestDatabaseTarget(
  testMode: string | undefined,
  databaseUrl: string | undefined,
  directUrl: string | undefined,
  vercelEnvironment: string | undefined,
): void {
  if (testMode !== 'true') return;
  if (vercelEnvironment === 'production') {
    throw new Error('Clinic integration-test mode cannot run in production.');
  }

  const parseLocalTestDatabaseUrl = (value: string | undefined, variableName: string): URL => {
    if (!value) {
      throw new Error(`${variableName} must point to a local test database in integration-test mode.`);
    }

    let database: URL;
    try {
      database = new URL(value);
    } catch {
      throw new Error(`${variableName} must be a valid PostgreSQL URL in integration-test mode.`);
    }
    if (
      !['postgres:', 'postgresql:'].includes(database.protocol)
      || !['localhost', '127.0.0.1'].includes(database.hostname)
      || !/(?:^|[_-])test(?:$|[_-])/i.test(decodeURIComponent(database.pathname.slice(1)))
    ) {
      throw new Error(`${variableName} must point to a local PostgreSQL database with a test-only name.`);
    }
    return database;
  };

  const runtimeDatabase = parseLocalTestDatabaseUrl(databaseUrl, 'DATABASE_URL');
  const migrationDatabase = parseLocalTestDatabaseUrl(directUrl, 'DIRECT_URL');
  if (
    runtimeDatabase.hostname !== migrationDatabase.hostname
    || runtimeDatabase.port !== migrationDatabase.port
    || runtimeDatabase.pathname !== migrationDatabase.pathname
  ) {
    throw new Error('DATABASE_URL and DIRECT_URL must target the same local test database in integration-test mode.');
  }
}

export async function createApp(): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  app.useBodyParser('json', { limit: '4mb' });
  const config = app.get(ConfigService);
  validateTestDatabaseTarget(
    config.get<string>('CSK_E2E_TEST_MODE'),
    config.get<string>('DATABASE_URL'),
    config.get<string>('DIRECT_URL'),
    config.get<string>('VERCEL_ENV'),
  );
  validateProductionDatabaseTarget(
    config.get<string>('VERCEL_ENV'),
    config.get<string>('DATABASE_URL'),
  );
  const origins = (config.get<string>('CORS_ORIGINS')
    ?? 'http://localhost:3000,http://localhost:8000,http://127.0.0.1:8000,http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const jwtSecret = config.get<string>('JWT_SECRET');

  if (!jwtSecret || jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be configured with at least 32 characters.');
  }

  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({ origin: origins, credentials: true });
  app.setGlobalPrefix('api');
  const swaggerConfig = new DocumentBuilder()
    .setTitle('CSK Clinic API')
    .setDescription('Clinic management API')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  return app;
}

async function bootstrap(): Promise<void> {
  const app = await createApp();
  const config = app.get(ConfigService);
  const port = Number(config.get<string>('PORT') ?? 3001);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  app.enableShutdownHooks();
  await app.listen(port);
}

if (require.main === module) {
  void bootstrap();
}
