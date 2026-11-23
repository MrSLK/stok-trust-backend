import { createHash, randomUUID } from "crypto";
import { Injectable, InternalServerErrorException, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import axios from "axios";

interface CloudinaryCredentials {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

interface CloudinaryUploadResponse {
  secure_url: string;
  public_id: string;
}

@Injectable()
export class PaymentProofStorageService {
  private readonly logger = new Logger(PaymentProofStorageService.name);

  constructor(private readonly configService: ConfigService) {}

  async uploadPdf(file: Express.Multer.File, contributionId: string): Promise<{ fileUrl: string; publicId: string }> {
    const credentials = this.getCredentials();
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const publicId = `contribution-${contributionId}-${randomUUID()}`;
    const signedParams = { folder: "payment-proofs", public_id: publicId, timestamp };
    const form = new URLSearchParams({
      ...signedParams,
      api_key: credentials.apiKey,
      signature: this.sign(signedParams, credentials.apiSecret),
      file: `data:application/pdf;base64,${file.buffer.toString("base64")}`
    });

    try {
      const { data } = await axios.post<CloudinaryUploadResponse>(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(credentials.cloudName)}/raw/upload`,
        form.toString(),
        {
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          maxBodyLength: 15 * 1024 * 1024,
          maxContentLength: 15 * 1024 * 1024,
          timeout: 30_000
        }
      );
      if (!data.secure_url || !data.public_id) {
        throw new ServiceUnavailableException("Cloudinary returned an incomplete upload response");
      }
      return { fileUrl: data.secure_url, publicId: data.public_id };
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      this.logger.error("Cloudinary payment proof upload failed", error instanceof Error ? error.message : undefined);
      throw new ServiceUnavailableException("Could not upload the payment proof");
    }
  }

  async deleteFile(publicId: string): Promise<void> {
    const credentials = this.getCredentials();
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signedParams = { public_id: publicId, timestamp };
    const form = new URLSearchParams({
      ...signedParams,
      api_key: credentials.apiKey,
      signature: this.sign(signedParams, credentials.apiSecret)
    });

    await axios.post(`https://api.cloudinary.com/v1_1/${encodeURIComponent(credentials.cloudName)}/raw/destroy`, form.toString(), {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      timeout: 30_000
    });
  }

  private getCredentials(): CloudinaryCredentials {
    const credentials = {
      cloudName: this.configService.get<string>("cloudinary.cloudName"),
      apiKey: this.configService.get<string>("cloudinary.apiKey"),
      apiSecret: this.configService.get<string>("cloudinary.apiSecret")
    };
    if (!credentials.cloudName || !credentials.apiKey || !credentials.apiSecret) {
      throw new InternalServerErrorException("Payment proof storage is not configured");
    }
    return {
      cloudName: credentials.cloudName,
      apiKey: credentials.apiKey,
      apiSecret: credentials.apiSecret
    };
  }

  private sign(params: Record<string, string>, apiSecret: string): string {
    const payload = Object.entries(params)
      .filter(([, value]) => value !== "")
      .sort(([first], [second]) => first.localeCompare(second))
      .map(([key, value]) => `${key}=${value}`)
      .join("&");
    return createHash("sha1").update(`${payload}${apiSecret}`).digest("hex");
  }
}
