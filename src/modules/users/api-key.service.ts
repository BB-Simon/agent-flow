import { Injectable, NotFoundException } from '@nestjs/common';
import { generateRawToken, hashToken } from '../../common/utils/token.util';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateApiKeyDto } from './dto/create-api-key.dto';

const KEY_PREFIX = 'af_';

@Injectable()
export class ApiKeyService {
  constructor(private readonly prisma: PrismaService) {}

  /** Returns the raw key — this is the only time it's ever visible. */
  async create(teamId: string, createdById: string, dto: CreateApiKeyDto) {
    const rawKey = `${KEY_PREFIX}${generateRawToken()}`;

    const apiKey = await this.prisma.apiKey.create({
      data: {
        teamId,
        createdById,
        name: dto.name,
        keyHash: hashToken(rawKey),
        keyPrefix: rawKey.slice(0, 10),
        scopes: dto.scopes ?? ['runs:trigger'],
      },
    });

    return {
      id: apiKey.id,
      name: apiKey.name,
      scopes: apiKey.scopes,
      createdAt: apiKey.createdAt,
      key: rawKey,
    };
  }

  list(teamId: string) {
    return this.prisma.apiKey.findMany({
      where: { teamId },
      select: {
        id: true,
        name: true,
        keyPrefix: true,
        scopes: true,
        lastUsedAt: true,
        revokedAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revoke(teamId: string, id: string) {
    const apiKey = await this.prisma.apiKey.findFirst({
      where: { id, teamId },
    });
    if (!apiKey) {
      throw new NotFoundException('API key not found');
    }
    if (apiKey.revokedAt) {
      return; // already revoked
    }
    await this.prisma.apiKey.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
  }
}
