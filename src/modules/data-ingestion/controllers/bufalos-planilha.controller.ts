import { Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { SupabaseAuthGuard } from '../../auth/guards/auth.guard';
import { User } from '../../auth/decorators/user.decorator';
import { ImportResponseDto } from '../dto';
import { MulterFile } from '../interfaces';
import { BufalosPlanilhaService } from '../services/bufalos-planilha.service';

@ApiBearerAuth('JWT-auth')
@UseGuards(SupabaseAuthGuard)
@ApiTags('Planilhas de búfalos')
@Controller('propriedades/:propriedadeId/data-ingestion')
export class BufalosPlanilhaController {
  constructor(private readonly planilhaBufalos: BufalosPlanilhaService) {}

  @Post('bufalos')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 50 * 1024 * 1024 } }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Importar cadastro de búfalos em XLSX' })
  @ApiBody({ schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } })
  @ApiResponse({ status: 200, type: ImportResponseDto })
  async importBufalos(@Param('propriedadeId', ParseUUIDPipe) propriedadeId: string, @UploadedFile() file: MulterFile, @User() user: any): Promise<ImportResponseDto> {
    return this.planilhaBufalos.importar(propriedadeId, user, file);
  }

  @Get('bufalos/export')
  @ApiOperation({ summary: 'Exportar cadastro de búfalos em XLSX' })
  async exportBufalos(@Param('propriedadeId', ParseUUIDPipe) propriedadeId: string, @User() user: any, @Res() res: Response): Promise<void> {
    const cancelamento = new AbortController();
    const cancelar = () => cancelamento.abort();
    res.once('close', cancelar);
    let diretorio: string | undefined;
    try {
      diretorio = await mkdtemp(join(tmpdir(), 'buffs-planilha-'));
      const arquivo = join(diretorio, 'bufalos.xlsx');
      await this.planilhaBufalos.exportar(propriedadeId, user, arquivo, cancelamento.signal);
      const { size } = await stat(arquivo);
      if (res.destroyed) return;
      res.set({
        'Cache-Control': 'private, no-store',
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="bufalos.xlsx"',
        'Content-Length': size,
      });
      await pipeline(createReadStream(arquivo), res);
    } catch (erro) {
      if (!res.destroyed) throw erro;
    } finally {
      res.off('close', cancelar);
      if (diretorio) await rm(diretorio, { recursive: true, force: true });
    }
  }

}
