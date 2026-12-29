import { BadRequestException, Body, Controller, HttpCode, Param, Patch, Post, Req, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { memoryStorage } from "multer";
import { JwtAuthGuard, type AuthenticatedRequest } from "../auth/jwt-auth.guard";
import { RC_DEPOSITION_FILE_BYTES, RcTransportService } from "./rc-transport.service";

@Controller("rc-workbooks/:id/transport")
@UseGuards(JwtAuthGuard)
export class RcTransportController {
  constructor(private readonly transport: RcTransportService) {}
  @Post("import")
  @HttpCode(200)
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: RC_DEPOSITION_FILE_BYTES, files: 1, fields: 2 } }))
  importFile(@Param("id") id: string, @Body("baseRevision") revision: string | undefined, @Body("categoryId") categoryId: string | undefined,
    @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined, @Req() req: AuthenticatedRequest) {
    const base = Number(revision);
    if (!file || !categoryId || revision === undefined || revision.trim().length === 0 || !Number.isInteger(base) || base < 0)
      throw new BadRequestException("Provide the deposition file, its release category and its base revision");
    return this.transport.importFile(id, base, categoryId, file, { username: req.user!.username });
  }
  @Patch()
  save(@Param("id") id: string, @Body() body: unknown, @Req() req: AuthenticatedRequest) { return this.transport.save(id, body, { username: req.user!.username }); }
}
