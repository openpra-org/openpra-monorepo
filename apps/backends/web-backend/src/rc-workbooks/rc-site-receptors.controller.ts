import { BadRequestException, Body, Controller, Get, HttpCode, Param, Patch, Post, Req, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { memoryStorage } from "multer";
import { JwtAuthGuard, type AuthenticatedRequest } from "../auth/jwt-auth.guard";
import { RcSiteReceptorsService } from "./rc-site-receptors.service";

@Controller("rc-workbooks/:id/site-receptors")
@UseGuards(JwtAuthGuard)
export class RcSiteReceptorsController {
  constructor(private readonly sites: RcSiteReceptorsService) {}
  @Post("import")
  @HttpCode(200)
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 1 } }))
  importFile(@Param("id") id: string, @Body("baseRevision") revision: string | undefined,
    @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined, @Req() req: AuthenticatedRequest) {
    const base = Number(revision);
    if (!file || revision === undefined || revision.trim().length === 0 || !Number.isInteger(base) || base < 0) throw new BadRequestException("Provide the site file and its base revision");
    return this.sites.importFile(id, base, file, { username: req.user!.username });
  }
  @Patch()
  save(@Param("id") id: string, @Body() body: unknown, @Req() req: AuthenticatedRequest) { return this.sites.save(id, body, { username: req.user!.username }); }
  @Get("files/:documentId")
  original(@Param("id") id: string, @Param("documentId") documentId: string, @Req() req: AuthenticatedRequest) { return this.sites.original(id, documentId, { username: req.user!.username }); }
}
