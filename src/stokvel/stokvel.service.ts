import { BadRequestException, Injectable, Logger, NotFoundException, ForbiddenException } from "@nestjs/common";
import { MemberRole } from "./../../libs/common/src/enums/member-role.enum";
import { StokvelInviteStatus } from "./../../libs/common/src/enums/stokvel-invite.enum";
import { StokvelRepository } from "./stokvel.repository";
import { SystemRole } from "./../../libs/common/src/enums/system-role.enum";
import { AuthenticatedUser } from "./../../libs/common/src/interfaces/authenticated-user.interface";
import { StokvelDto } from "./dto/stokvel.dto";
import { StokvelMembershipService } from "src/stokvel-membership/stokvel-membership.service";
import { CreateStokvelPolicyDto } from "./dto/create-stokvel-policy.dto";
import { StokvelPolicy, StokvelPolicyDocument } from "./../../libs/common/src/database/schemas/stokvel-policy.schema";
import { StokvelMembership, StokvelMembershipDocument } from "./../../libs/common/src/database/schemas/stokvel-membership.schema";
import { MonthlyContribution, MonthlyContributionDocument } from "./../../libs/common/src/database/schemas/monthly-contribution.schema";
import { StokvelInvite, StokvelInviteDocument } from "./../../libs/common/src/database/schemas/stokvel-invite.schema";
import { User, UserDocument } from "./../../libs/common/src/database/schemas/user.schema";
import { InjectModel } from "@nestjs/mongoose";
import { Model, PipelineStage } from "mongoose";
import { Response } from "express";
import { randomBytes } from "crypto";
import { CreateStokvelInviteDto } from "./dto/create-stokvel-invite.dto";
import { CommunicationService } from "./../../libs/common/src/utils/send-communication";
import { sendStokvelInviteTemplate } from "./templates/send-stokvel-invite";
import { ConfigService } from "@nestjs/config";
import { ConfigProps } from "../../libs/common/src/config/config.interface";
import PDFDocument from "pdfkit";
import moment from "moment-timezone";

@Injectable()
export class StokvelService {
  private readonly log = new Logger(StokvelService.name);
  constructor(
    private readonly stokvelRepository: StokvelRepository,

    private stokvelMembershipService: StokvelMembershipService,

    private readonly configService: ConfigService,

    private readonly communicationService: CommunicationService,

    @InjectModel(StokvelPolicy.name)
    private readonly stokvelPolicyModel: Model<StokvelPolicyDocument>,

    @InjectModel(StokvelMembership.name)
    private readonly stokvelMembershipsModel: Model<StokvelMembershipDocument>,

    @InjectModel(MonthlyContribution.name)
    private readonly monthlyContributionModel: Model<MonthlyContributionDocument>,

    @InjectModel(StokvelInvite.name)
    private readonly stokvelInviteModel: Model<StokvelInviteDocument>,

    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>
  ) {}

  async create(createDto: StokvelDto, userId: string) {
    // 1. Create stokvel

    const stokvel = await this.stokvelRepository.create({
      ...createDto,
      adminIds: [userId],
      createdBy: userId
    });

    // 2. Create membership (creator = admin)
    await this.stokvelMembershipService.create({
      userId,
      stokvelId: stokvel._id,
      role: MemberRole.ADMINISTRATOR
    });

    return stokvel;
  }

  async findAll(page: number, size: number, searchText: string, user: AuthenticatedUser) {
    const filter: Record<string, any> = {};

    // Search filter
    if (searchText?.trim()) {
      filter.$or = [
        {
          name: {
            $regex: searchText.trim(),
            $options: "i"
          }
        },
        {
          description: {
            $regex: searchText.trim(),
            $options: "i"
          }
        }
      ];
    }

    // Normal users can only see stokvels they are members of
    if (user.role !== SystemRole.ADMIN) {
      const memberships = await this.stokvelMembershipService.findByUserId(user._id);

      const stokvelIds = memberships.map(membership => membership.stokvelId);

      if (!stokvelIds.length) {
        return {
          data: [],
          meta: {
            total: 0,
            page,
            size,
            totalPages: 0
          }
        };
      }

      filter._id = {
        $in: stokvelIds
      };
    }

    // Use the existing repository method.
    // We are NOT modifying findAndPaginate().
    const result = await this.stokvelRepository.findAndPaginate(filter, {
      page,
      limit: size
    });

    if (!result.data?.length) {
      return result;
    }

    // Convert Mongoose documents to plain objects
    const stokvels = result.data.map(stokvel => stokvel.toObject());

    // Get only the stokvel IDs on the current page
    const stokvelIds = stokvels.map(stokvel => stokvel._id);

    // Get active member counts for all stokvels
    // on this page in ONE query.
    const memberCounts = await this.stokvelMembershipsModel.aggregate([
      {
        $match: {
          stokvelId: {
            $in: stokvelIds
          },
          isActive: true
        }
      },
      {
        $group: {
          _id: "$stokvelId",
          count: {
            $sum: 1
          }
        }
      }
    ]);

    // Create a lookup map:
    //
    // stokvelId -> active member count
    //
    const memberCountMap = new Map<string, number>();

    for (const item of memberCounts) {
      memberCountMap.set(item._id, item.count);
    }

    // Add activeMembers to each stokvel
    const data = stokvels.map(stokvel => ({
      ...stokvel,
      activeMembers: memberCountMap.get(stokvel._id) ?? 0
    }));

    return {
      ...result,
      data
    };
  }

  // async findAll(page: number, size: number, searchText: string, user: AuthenticatedUser) {
  //   const filter = {};

  //   if (searchText) {
  //     filter["$or"] = [{ name: { $regex: searchText, $options: "i" } }, { description: { $regex: searchText, $options: "i" } }];
  //   }

  //   if (user.role === SystemRole.ADMIN) {
  //     return this.stokvelRepository.findAndPaginate(filter, {
  //       page,
  //       limit: size
  //     });
  //   }

  //   const memberships = await this.stokvelMembershipService.findByUserId(user._id);
  //   const stokvelIds = memberships.map(m => m.stokvelId);

  //   if (!stokvelIds.length) {
  //     return {
  //       data: [],
  //       meta: {
  //         total: 0,
  //         page,
  //         size,
  //         totalPages: 0
  //       }
  //     };
  //   }

  //   // 3. Apply filter
  //   filter["_id"] = { $in: stokvelIds };

  //   return this.stokvelRepository.findAndPaginate(filter, {
  //     page,
  //     limit: size
  //   });
  // }

  async getStokvelMembers(page: number, size: number, searchText: string, stokvelId: string) {
    if (!stokvelId) throw new NotFoundException("Stokvel ID is required");

    const stokvel = await this.stokvelRepository.findById(stokvelId);
    if (!stokvel) throw new NotFoundException("Stokvel not found");
    const filter = {
      stokvelId
    };

    const aggregatePipeline: PipelineStage[] = [
      { $match: filter },
      {
        $lookup: {
          from: "users",
          localField: "userId",
          foreignField: "_id",
          as: "userDetails"
        }
      },
      { $unwind: "$userDetails" },
      {
        $project: {
          _id: 1,
          stokvelId: 1,
          userId: 1,
          role: 1,
          createdAt: 1,
          updatedAt: 1,
          "userDetails.profile": 1
        }
      },
      { $sort: { createdAt: -1 } },
      { $skip: (page - 1) * size },
      { $limit: size }
    ];
    const members = await this.stokvelMembershipsModel.aggregate(aggregatePipeline);
    const total = await this.stokvelMembershipsModel.countDocuments(filter).exec();

    return {
      stokvel,
      members,
      meta: {
        page: page,
        size: size,
        total
      }
    };
  }

  async findOne(id: string) {
    const stokvel = await this.stokvelRepository.findById(id);
    if (!stokvel) throw new NotFoundException("Stokvel not found");

    const members = await this.stokvelMembershipsModel.countDocuments({ stokvelId: id }).exec();
    const totalContributions = await this.monthlyContributionModel.countDocuments({ stokvelId: id }).exec();
    const totalPolicies = await this.stokvelPolicyModel.countDocuments({ stokvelId: id }).exec();
    // total payouts made
    // trust score
    return { stokvel, members, totalContributions, totalPolicies };
  }

  async update(id: string, updateDto: Partial<StokvelDto>) {
    const stokvel = await this.findOne(id);
    if (!stokvel) throw new NotFoundException("Stokvel not found");
    return await this.stokvelRepository.findByIdAndUpdate(id, updateDto);
  }

  async remove(id: string) {
    const stokvel = await this.findOne(id);
    if (!stokvel) throw new NotFoundException("Stokvel not found");
    return await this.stokvelRepository.findByIdAndDelete(id);
  }

  async createpolicy(userId: string, dto: CreateStokvelPolicyDto) {
    const existingPolicy = await this.stokvelPolicyModel.findOne({
      stokvelId: dto.stokvelId,
      isActive: true
    });

    const nextVersion = existingPolicy ? existingPolicy.version + 1 : 1;

    if (existingPolicy) {
      existingPolicy.isActive = false;
      await existingPolicy.save();
    }

    const createdPolicy = await this.stokvelPolicyModel.create({
      stokvelId: dto.stokvelId,
      purpose: dto.purpose,
      membershipRules: dto.membershipRules,
      contributionRules: dto.contributionRules,
      payoutRules: dto.payoutRules,
      meetingRules: dto.meetingRules,
      disputeRules: dto.disputeRules,
      constitutionAmendmentRules: dto.constitutionAmendmentRules,
      createdBy: userId,
      version: nextVersion,
      isActive: true
    });

    return createdPolicy;
  }

  async findActivePolicy(stokvelId: string) {
    const policy = await this.stokvelPolicyModel.findOne({
      stokvelId,
      isActive: true
    });

    if (!policy) {
      throw new NotFoundException("Active stokvel policy not found");
    }

    return policy;
  }

  async findPolicyHistory(stokvelId: string) {
    return await this.stokvelPolicyModel.find({ stokvelId });
  }

  async findPolicyVersion(stokvelId: string, version: number) {
    const policy = await this.stokvelPolicyModel.findOne({
      stokvelId,
      version
    });

    if (!policy) {
      throw new NotFoundException("Policy version not found");
    }

    return policy;
  }

  async generateConstitutionPdf(stokvelId: string, version: number | undefined, res: Response): Promise<void> {
    let query: Record<string, unknown>;

    if (version !== undefined) {
      query = { stokvelId, version };
    } else {
      query = { stokvelId, isActive: true };
    }

    const policy = await this.stokvelPolicyModel
      .findOne(query)
      .sort({ version: -1 })
      .populate("stokvelId", "name")
      .populate("createdBy", "profile.firstName profile.lastName profile.email")
      .exec();

    if (!policy) {
      throw version !== undefined
        ? new NotFoundException(`No constitution version ${version} found for this stokvel`)
        : new NotFoundException("No active constitution found for this stokvel");
    }

    const stokvel = policy.stokvelId as any;
    const creator = policy.createdBy as any;

    const doc = new PDFDocument({
      size: "A4",
      margins: { top: 60, bottom: 60, left: 60, right: 60 },
      info: {
        Title: `${stokvel?.name ?? "Stokvel"} Constitution`,
        Author: creator?.email ?? "Stokvel App",
        Subject: "Stokvel Constitution"
      },
      bufferPages: true
    });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="constitution-v${policy.version}.pdf"`);
    doc.pipe(res as any);

    // Header
    doc
      .fontSize(22)
      .font("Helvetica-Bold")
      .text(stokvel?.name ?? "Stokvel", { align: "center" });
    doc.moveDown(0.3);
    doc.fontSize(16).font("Helvetica").text("CONSTITUTION", { align: "center" });
    doc.moveDown(0.5);
    doc
      .fontSize(10)
      .fillColor("gray")
      .text(`Version ${policy.version}${policy.isActive ? "" : " (superseded)"}  |  Generated on ${moment().format("YYYY MMM DD")}`, {
        align: "center"
      });
    doc.fillColor("black").moveDown(1.5);

    // Sections
    const sections: Array<{ title: string; body: string }> = [
      { title: "1. Purpose", body: policy.purpose },
      { title: "2. Membership Rules", body: policy.membershipRules },
      { title: "3. Contribution Rules", body: policy.contributionRules },
      { title: "4. Payout Rules", body: policy.payoutRules },
      { title: "5. Meeting Rules", body: policy.meetingRules },
      { title: "6. Dispute Resolution", body: policy.disputeRules },
      { title: "7. Amendment of the Constitution", body: policy.constitutionAmendmentRules }
    ];

    for (const section of sections) {
      this.addSection(doc, section.title, section.body);
    }

    // Footer with page numbers (margins.bottom = 0 trick to avoid blank pages)
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const oldBottom = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc
        .fontSize(9)
        .fillColor("gray")
        .text(`Page ${i + 1} of ${range.count}  —  Constitution v${policy.version}`, 60, doc.page.height - 45, {
          align: "center",
          width: doc.page.width - 120,
          lineBreak: false
        });
      doc.page.margins.bottom = oldBottom;
    }

    doc.end();
  }

  async createInvite(stokvelId: string, dto: CreateStokvelInviteDto, invitedBy: string): Promise<StokvelInvite> {
    const stokvel = await this.stokvelRepository.findById(stokvelId);
    if (!stokvel) throw new NotFoundException("Stokvel not found");

    const email = dto.email.toLowerCase().trim();

    const pending = await this.stokvelInviteModel.findOne({
      stokvelId,
      email,
      inviteAccepted: false
    });
    if (pending) {
      throw new BadRequestException("An invite is already pending for this email address");
    }

    // Ensure the invite code is always unique (in case of a collision)

    const inviteCode = await this.generateStokvelInviteCode();
    const invite = await this.stokvelInviteModel.create({
      ...dto,
      email,
      stokvelId,
      invitedBy,
      inviteCode
    });

    const { frontendBaseUrl } = this.configService.get<ConfigProps["systemLinks"]>("systemLinks");

    const inviteLink = `${frontendBaseUrl}/join/${inviteCode}`;

    await this.communicationService.sendEmail({
      to: email,
      subject: `You've been invited to join ${stokvel.name}`,
      html: sendStokvelInviteTemplate({
        firstName: dto.firstName,
        stokvelName: stokvel.name,
        inviteCode,
        inviteLink
      })
    });

    return invite;
  }

  async getByCode(code: string) {
    const invite = await this.stokvelInviteModel.findOne({ inviteCode: code }).lean();
    if (!invite) throw new NotFoundException("Invite not found or invalid");

    const stokvel = await this.stokvelRepository.findById(invite.stokvelId);
    if (!stokvel) throw new NotFoundException("Stokvel not found");

    const policy = await this.stokvelPolicyModel.findOne({ stokvelId: invite.stokvelId, isActive: true }).sort({ version: -1 }).lean();

    // Does this email already have an account?
    const existingUser = await this.userModel.findOne({ "profile.email": invite.email }).select("_id").lean();

    return {
      inviteCode: invite.inviteCode,
      firstName: invite.firstName,
      lastName: invite.lastName,
      email: invite.email,
      cellNumber: invite.cellNumber,
      inviteStatus: invite.inviteStatus,
      hasAccount: Boolean(existingUser),
      stokvel: {
        _id: stokvel._id,
        name: stokvel.name,
        description: stokvel.description
      },
      constitution: policy
        ? {
            version: policy.version,
            purpose: policy.purpose,
            membershipRules: policy.membershipRules,
            contributionRules: policy.contributionRules,
            payoutRules: policy.payoutRules,
            meetingRules: policy.meetingRules,
            disputeRules: policy.disputeRules,
            constitutionAmendmentRules: policy.constitutionAmendmentRules
          }
        : null
    };
  }

  async updateInvite(
    code: string,
    userId: string,
    newInviteStatus: StokvelInviteStatus
  ): Promise<{ success: boolean; inviteStatus: string }> {
    const invite = await this.stokvelInviteModel.findOne({
      inviteCode: code.toUpperCase()
    });
    if (!invite) throw new NotFoundException("Invite not found");
    if (invite.inviteStatus === StokvelInviteStatus.DECLINED) throw new BadRequestException("This invite was declined");
    if (invite.inviteStatus === StokvelInviteStatus.ACCEPTED) throw new BadRequestException("This invite has already been accepted");

    invite.inviteStatus = newInviteStatus;
    await invite.save();

    if (newInviteStatus === StokvelInviteStatus.ACCEPTED) {
      const user = await this.userModel.findById(userId);
      if (!user) throw new NotFoundException("User not found");
      if (user.profile?.email?.toLowerCase() !== invite.email?.toLowerCase())
        throw new ForbiddenException("This invite is linked to a different email address");

      invite.userId = userId;
      // TODO: also add the user to the stokvel's members collection here
      await this.stokvelRepository.findByIdAndUpdate(invite.stokvelId, { $push: { members: userId } });
      await this.stokvelMembershipService.create({
        userId,
        stokvelId: invite.stokvelId,
        role: MemberRole.MEMBER
      });
    }
    return { success: true, inviteStatus: newInviteStatus };
  }

  private addSection(doc: PDFKit.PDFDocument, title: string, body: string) {
    if (doc.y > doc.page.height - 160) doc.addPage();
    doc.fontSize(13).font("Helvetica-Bold").text(title);
    doc.moveDown(0.4);
    doc.fontSize(11).font("Helvetica").text(body, { align: "justify", lineGap: 3 });
    doc.moveDown(1.2);
  }

  private async generateStokvelInviteCode(): Promise<string> {
    let inviteCode = randomBytes(4).toString("hex").toUpperCase();
    let existingInvite = await this.stokvelInviteModel.findOne({ inviteCode });
    while (existingInvite) {
      inviteCode = randomBytes(4).toString("hex").toUpperCase();
      existingInvite = await this.stokvelInviteModel.findOne({ inviteCode });
    }
    return inviteCode;
  }

  private async countMembersByStokvelId(stokvelId: string): Promise<number> {
    return this.stokvelMembershipsModel.countDocuments({
      stokvelId
    });
  }
}
