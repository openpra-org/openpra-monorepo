import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { createReadStream } from "fs";
import { rm } from "fs/promises";
import { pipeline } from "stream/promises";
import { memoryStorage } from "multer";
import type { Project } from "interfaces-shared-types";
import { JwtAuthGuard, type AuthenticatedRequest } from "../auth/jwt-auth.guard";
import { ProjectBundleExportService } from "./project-bundle-export.service";
import { ProjectBundleImportService } from "./project-bundle-import.service";

interface UploadedBundle {
  buffer: Buffer;
}

const BYTE_UNITS: readonly (readonly [string, number])[] = [["gb", 1024 ** 3], ["mb", 1024 ** 2], ["kb", 1024], ["b", 1]];
const ENCODED_HEADER_CHARACTERS: readonly (readonly [string, string])[] = [["'", "%27"], ["(", "%28"], [")", "%29"], ["*", "%2A"]];

function byteLimit(text: string): number {
  const lowered = text.trim().toLowerCase();
  const unit = BYTE_UNITS.find(([suffix]) => lowered.endsWith(suffix));
  const amount = Number(unit === undefined ? lowered : lowered.slice(0, -unit[0].length).trim());
  if (!Number.isFinite(amount) || amount <= 0) throw new Error(`HTTP_JSON_LIMIT "${text}" is not a size`);
  return Math.floor(amount * (unit === undefined ? 1 : unit[1]));
}

function attachmentHeader(filename: string): string {
  const fallback = Array.from(filename).map((character) => (character.charCodeAt(0) > 126 || character === "\"" || character === "\\" ? "_" : character)).join("");
  const encoded = ENCODED_HEADER_CHARACTERS.reduce((text, [character, code]) => text.split(character).join(code), encodeURIComponent(filename));
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

const BUNDLE_UPLOAD_LIMIT = byteLimit(process.env["HTTP_JSON_LIMIT"] ?? "256mb");

@Controller("projects")
@UseGuards(JwtAuthGuard)
export class ProjectBundlesController {
  constructor(
    private readonly exportService: ProjectBundleExportService,
    private readonly importService: ProjectBundleImportService,
  ) {}

  @Get(":id/bundle")
  async exportBundle(
    @Param("id") id: string,
    @Query("documents") documents: string | undefined,
    @Query("runs") runs: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() response: Response,
  ): Promise<void> {
    const bundle = await this.exportService.exportBundle(id, { documents: documents !== "false", analysisRuns: runs !== "false" }, { username: req.user!.username });
    try {
      response.status(HttpStatus.OK);
      response.setHeader("Content-Type", "application/zip");
      response.setHeader("Content-Length", String(bundle.size));
      response.setHeader("Content-Disposition", attachmentHeader(bundle.filename));
      await pipeline(createReadStream(bundle.path), response);
    } finally {
      await rm(bundle.path, { force: true });
    }
  }

  @Post("bundle")
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: BUNDLE_UPLOAD_LIMIT } }))
  importBundle(@UploadedFile() file: UploadedBundle | undefined, @Req() req: AuthenticatedRequest): Promise<Project> {
    if (file === undefined) throw new BadRequestException("Choose a project bundle to import.");
    return this.importService.importBundle(file.buffer, { username: req.user!.username });
  }
}
