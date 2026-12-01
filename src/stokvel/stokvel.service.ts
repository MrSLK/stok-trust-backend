import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, ForbiddenException } from "@nestjs/common";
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
import { Stokvel, StokvelDocument } from "./../../libs/common/src/database/schemas/stokvel.schema";
import { User, UserDocument } from "./../../libs/common/src/database/schemas/user.schema";
import { InjectModel } from "@nestjs/mongoose";
import { Model, PipelineStage } from "mongoose";
import { Response } from "express";
import { randomBytes } from "crypto";
import { CreateStokvelInviteDto } from "./dto/create-stokvel-invite.dto";
import { UpdateStokvelInviteDto } from "./dto/update-stokvel-invite";
import { STOKVEL_BANK_BRANCH_CODES, SubmitStokvelBankingDetailsDto } from "./dto/submit-stokvel-banking-details.dto";
import { CommunicationService } from "./../../libs/common/src/utils/send-communication";
import { sendStokvelInviteTemplate } from "./templates/send-stokvel-invite";
import { sendBankingDetailsApprovalTemplate } from "./templates/send-banking-details-approval";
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
    private readonly userModel: Model<UserDocument>,

    @InjectModel(Stokvel.name)
    private readonly stokvelModel: Model<StokvelDocument>
  ) {}

  async create(createDto: StokvelDto, userId: string) {
    // 1. Create stokvel

    const stokvel = await this.stokvelRepository.create({
      name: createDto.name,
      type: createDto.type,
      description: createDto.description,
      location: createDto.location,
      monthlyContribution: createDto.monthlyContribution,
      nasasaRegistrationNumber: createDto.nasasaRegistrationNumber,
      adminIds: [userId],
      createdBy: userId,
      isComplete: false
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

    const [memberCounts, activePolicies] = await Promise.all([
      this.stokvelMembershipsModel.aggregate([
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
      ]),
      this.stokvelPolicyModel
        .find({ stokvelId: { $in: stokvelIds }, isActive: true })
        .select("stokvelId")
        .lean()
        .exec()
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
    const completeStokvelIds = new Set(activePolicies.map(policy => policy.stokvelId));
    const data = stokvels.map(stokvel => ({
      ...stokvel,
      isComplete: completeStokvelIds.has(stokvel._id),
      activeMembers: memberCountMap.get(stokvel._id) ?? 0
    }));

    return {
      ...result,
      data
    };
  }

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
    const activePolicy = await this.stokvelPolicyModel.findOne({ stokvelId: id, isActive: true }).lean().exec();
    // total payouts made
    // trust score
    return {
      stokvel: { ...stokvel.toObject(), isComplete: Boolean(activePolicy) },
      members,
      totalContributions,
      totalPolicies
    };
  }

  async getBankingDetails(stokvelId: string, userId: string) {
    const membership = await this.stokvelMembershipsModel.findOne({
      stokvelId,
      userId,
      isActive: true
    });
    if (!membership) throw new ForbiddenException("Only active stokvel members can view banking details");

    const isAdmin = membership.role === MemberRole.ADMINISTRATOR;
    const bankingFields = isAdmin ? "+bankingDetails +pendingBankingDetails" : "+bankingDetails";
    const stokvel = await this.stokvelModel.findById(stokvelId).select(bankingFields).exec();
    if (!stokvel) throw new NotFoundException("Stokvel not found");

    const pending = isAdmin ? stokvel.pendingBankingDetails : null;
    const activeOtherAdminCount = isAdmin
      ? await this.stokvelMembershipsModel.countDocuments({
          stokvelId,
          role: MemberRole.ADMINISTRATOR,
          isActive: true,
          userId: { $in: stokvel.adminIds, $ne: userId }
        })
      : 0;
    const pendingProposer = pending
      ? await this.userModel.findById(pending.proposedBy).select("profile.firstName profile.lastName").lean().exec()
      : null;
    return {
      bankingDetails: stokvel.bankingDetails ?? null,
      isAdmin,
      activeOtherAdminCount,
      pendingBankingDetails: pending
        ? {
            status: pending.status,
            details: pending.details,
            proposedBy: pending.proposedBy,
            proposedByName: pendingProposer
              ? `${pendingProposer.profile.firstName} ${pendingProposer.profile.lastName}`.trim()
              : "Stokvel administrator",
            proposedAt: pending.proposedAt,
            approvalsReceived: pending.approvals.length,
            approvalsRequired: 2,
            approvedByMe: pending.approvals.includes(userId),
            canApprove: pending.proposedBy !== userId && !pending.approvals.includes(userId)
          }
        : null
    };
  }

  async submitBankingDetails(stokvelId: string, userId: string, dto: SubmitStokvelBankingDetailsDto) {
    const stokvel = await this.stokvelModel.findById(stokvelId).select("+pendingBankingDetails").exec();
    if (!stokvel) throw new NotFoundException("Stokvel not found");

    const membership = await this.stokvelMembershipsModel.findOne({
      stokvelId,
      userId,
      isActive: true
    });
    if (!membership || membership.role !== MemberRole.ADMINISTRATOR) {
      throw new ForbiddenException("Only an active stokvel administrator can submit banking details");
    }
    const branchCode = STOKVEL_BANK_BRANCH_CODES[dto.bankName];
    if (!branchCode) throw new BadRequestException("Select a supported bank");

    const activeAdminMemberships = await this.stokvelMembershipsModel
      .find({
        stokvelId,
        role: MemberRole.ADMINISTRATOR,
        isActive: true
      })
      .select("userId")
      .lean()
      .exec();
    const recipientIds = activeAdminMemberships
      .map(admin => admin.userId)
      .filter(adminId => adminId !== userId && stokvel.adminIds.includes(adminId));
    const [proposer, recipients] = await Promise.all([
      this.userModel.findById(userId).select("profile.firstName profile.lastName").lean().exec(),
      this.userModel
        .find({ _id: { $in: recipientIds } })
        .select("profile.firstName profile.lastName profile.email")
        .lean()
        .exec()
    ]);
    if (!proposer) throw new NotFoundException("Administrator account not found");
    if (recipients.length !== recipientIds.length || recipients.some(admin => !admin.profile?.email)) {
      throw new ConflictException("All administrators must have an email address to receive approval notifications");
    }

    const proposalId = randomBytes(12).toString("hex");
    const pendingProposalFilter = stokvel.pendingBankingDetails
      ? { "pendingBankingDetails.proposalId": stokvel.pendingBankingDetails.proposalId }
      : {
          $or: [{ pendingBankingDetails: null }, { pendingBankingDetails: { $exists: false } }]
        };
    const updateResult = await this.stokvelModel.updateOne(
      {
        _id: stokvelId,
        ...pendingProposalFilter
      },
      {
        $set: {
          pendingBankingDetails: {
            proposalId,
            status: "pending",
            details: {
              bankName: dto.bankName.trim(),
              accountHolderName: stokvel.name,
              accountNumber: dto.accountNumber.trim(),
              branchCode,
              accountType: dto.accountType.trim()
            },
            proposedBy: userId,
            proposedAt: new Date(),
            approvals: []
          }
        }
      }
    );
    if (!updateResult.modifiedCount) {
      throw new ConflictException("A banking details proposal is already awaiting approval");
    }

    const proposedBy = `${proposer.profile.firstName} ${proposer.profile.lastName}`.trim();
    const frontendBaseUrl = this.configService.get<string>("systemLinks.frontendBaseUrl") ?? "";
    if (recipients.length) {
      await Promise.all(
        recipients.map(admin =>
          this.communicationService.sendEmail({
            to: admin.profile.email,
            subject: `Banking details approval required for ${stokvel.name}`,
            html: sendBankingDetailsApprovalTemplate({
              recipientName: admin.profile.firstName,
              stokvelName: stokvel.name,
              proposedBy,
              reviewLink: `${frontendBaseUrl}/dashboard/stokvel/${encodeURIComponent(stokvelId)}`
            })
          })
        )
      );
    }

    return this.getBankingDetails(stokvelId, userId);
  }

  async approveBankingDetails(stokvelId: string, userId: string) {
    const membership = await this.stokvelMembershipsModel.findOne({
      stokvelId,
      userId,
      isActive: true
    });
    if (!membership || membership.role !== MemberRole.ADMINISTRATOR) {
      throw new ForbiddenException("Only an active stokvel administrator can approve banking details");
    }

    const stokvel = await this.stokvelModel.findById(stokvelId).select("+pendingBankingDetails").exec();
    if (!stokvel) throw new NotFoundException("Stokvel not found");
    const pending = stokvel.pendingBankingDetails;
    if (!pending) throw new ConflictException("There is no banking details proposal awaiting approval");
    if (pending.proposedBy === userId) {
      throw new ForbiddenException("Administrators cannot approve their own banking details proposal");
    }
    if (pending.approvals.includes(userId)) {
      throw new ConflictException("You have already approved this banking details proposal");
    }

    const approval = await this.stokvelModel.updateOne(
      {
        _id: stokvelId,
        "pendingBankingDetails.proposalId": pending.proposalId,
        "pendingBankingDetails.proposedBy": { $ne: userId },
        "pendingBankingDetails.approvals": { $ne: userId }
      },
      { $addToSet: { "pendingBankingDetails.approvals": userId } }
    );
    if (!approval.modifiedCount) {
      throw new ConflictException("This proposal changed or you have already approved it");
    }

    const updatedStokvel = await this.stokvelModel.findById(stokvelId).select("+bankingDetails +pendingBankingDetails").exec();
    const updatedPending = updatedStokvel?.pendingBankingDetails;
    if (updatedPending && updatedPending.approvals.length >= 2) {
      await this.stokvelModel.updateOne(
        {
          _id: stokvelId,
          "pendingBankingDetails.proposalId": updatedPending.proposalId,
          $expr: {
            $gte: [{ $size: { $ifNull: ["$pendingBankingDetails.approvals", []] } }, 2]
          }
        },
        {
          $set: { bankingDetails: updatedPending.details },
          $unset: { pendingBankingDetails: "" }
        }
      );
    }

    return this.getBankingDetails(stokvelId, userId);
  }

  async update(id: string, updateDto: Partial<StokvelDto>) {
    const stokvel = await this.findOne(id);
    if (!stokvel) throw new NotFoundException("Stokvel not found");
    const allowedFields = new Set(["name", "type", "description", "location", "monthlyContribution", "nasasaRegistrationNumber"]);
    const invalidFields = Object.keys(updateDto).filter(field => !allowedFields.has(field));
    if (invalidFields.length) {
      throw new BadRequestException(`Unsupported stokvel update field: ${invalidFields.join(", ")}`);
    }
    return await this.stokvelRepository.findByIdAndUpdate(id, updateDto);
  }

  async remove(id: string) {
    const stokvel = await this.findOne(id);
    if (!stokvel) throw new NotFoundException("Stokvel not found");
    return await this.stokvelRepository.findByIdAndDelete(id);
  }

  async createpolicy(userId: string, dto: CreateStokvelPolicyDto) {
    const stokvel = await this.stokvelRepository.findById(dto.stokvelId);
    if (!stokvel) throw new NotFoundException("Stokvel not found");

    const membership = await this.stokvelMembershipsModel.findOne({
      stokvelId: dto.stokvelId,
      userId,
      isActive: true
    });
    if (!membership || membership.role !== MemberRole.ADMINISTRATOR) {
      throw new ForbiddenException("Only an active stokvel administrator can create its constitution");
    }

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

    await this.stokvelModel.updateOne({ _id: dto.stokvelId }, { $set: { isComplete: true } });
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
    const role = dto.role ?? MemberRole.MEMBER;

    if (role === MemberRole.ADMINISTRATOR) {
      if (!invitedBy) {
        throw new ForbiddenException("Only an active stokvel administrator can invite another administrator");
      }
      const inviterMembership = await this.stokvelMembershipsModel.findOne({
        stokvelId,
        userId: invitedBy,
        isActive: true
      });
      if (!inviterMembership || inviterMembership.role !== MemberRole.ADMINISTRATOR) {
        throw new ForbiddenException("Only an active stokvel administrator can invite another administrator");
      }

      const pendingAdminInvites = await this.stokvelInviteModel.countDocuments({
        stokvelId,
        role: MemberRole.ADMINISTRATOR,
        inviteStatus: StokvelInviteStatus.PENDING
      });
      if ((stokvel.adminIds?.length ?? 0) + pendingAdminInvites >= 3) {
        throw new ConflictException("The stokvel has reached its administrator limit");
      }
    }

    const pending = await this.stokvelInviteModel.findOne({
      stokvelId,
      email,
      inviteStatus: StokvelInviteStatus.PENDING
    });
    if (pending) {
      if (role === MemberRole.ADMINISTRATOR && pending.role !== MemberRole.ADMINISTRATOR) {
        pending.role = role;
        pending.invitedBy = invitedBy;
        await pending.save();

        const { frontendBaseUrl } = this.configService.get<ConfigProps["systemLinks"]>("systemLinks");
        const inviteLink = `${frontendBaseUrl}/join/${pending.inviteCode}`;
        await this.communicationService.sendEmail({
          to: email,
          subject: `You've been invited to join ${stokvel.name}`,
          html: sendStokvelInviteTemplate({
            firstName: pending.firstName,
            stokvelName: stokvel.name,
            inviteCode: pending.inviteCode,
            inviteLink,
            isAdministrator: true
          })
        });
        return pending;
      }
      throw new BadRequestException("An invite is already pending for this email address");
    }

    // Ensure the invite code is always unique (in case of a collision)

    const inviteCode = await this.generateStokvelInviteCode();
    const invite = await this.stokvelInviteModel.create({
      ...dto,
      email,
      stokvelId,
      invitedBy,
      inviteCode,
      role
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
        inviteLink,
        isAdministrator: role === MemberRole.ADMINISTRATOR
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
      role: invite.role ?? MemberRole.MEMBER,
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

  async getInvitesForUser(userId: string) {
    const user = await this.userModel.findById(userId).select("profile.email").lean().exec();
    const email = user?.profile?.email?.toLowerCase().trim();
    if (!email) throw new NotFoundException("User email not found");

    const invites = await this.stokvelInviteModel
      .find({ $or: [{ email }, { userId }] })
      .sort({ createdAt: -1 })
      .lean()
      .exec();
    if (invites.length === 0) return { data: [], meta: { total: 0 } };

    const stokvelIds = [...new Set(invites.map(invite => invite.stokvelId))];
    const inviterIds = [...new Set(invites.map(invite => invite.invitedBy).filter(Boolean))];
    const [stokvels, inviters, policies] = await Promise.all([
      this.stokvelModel
        .find({ _id: { $in: stokvelIds } })
        .select("_id name description type monthlyContribution")
        .lean()
        .exec(),
      this.userModel
        .find({ _id: { $in: inviterIds } })
        .select("_id profile.firstName profile.lastName")
        .lean()
        .exec(),
      this.stokvelPolicyModel
        .find({ stokvelId: { $in: stokvelIds }, isActive: true })
        .sort({ version: -1 })
        .select(
          "stokvelId version purpose membershipRules contributionRules payoutRules meetingRules disputeRules constitutionAmendmentRules"
        )
        .lean()
        .exec()
    ]);

    const stokvelById = new Map(stokvels.map(stokvel => [stokvel._id, stokvel]));
    const inviterById = new Map(inviters.map(inviter => [inviter._id, inviter]));
    const policyByStokvelId = new Map<string, (typeof policies)[number]>();
    for (const policy of policies) {
      if (!policyByStokvelId.has(policy.stokvelId)) {
        policyByStokvelId.set(policy.stokvelId, policy);
      }
    }

    return {
      data: invites.map(invite => {
        const stokvel = stokvelById.get(invite.stokvelId);
        const inviter = invite.invitedBy ? inviterById.get(invite.invitedBy) : undefined;
        const policy = policyByStokvelId.get(invite.stokvelId);
        return {
          _id: invite._id,
          inviteCode: invite.inviteCode,
          status: invite.inviteStatus,
          invitedAt: invite.createdAt,
          invitee: {
            firstName: invite.firstName,
            lastName: invite.lastName,
            email: invite.email
          },
          stokvel: stokvel
            ? {
                _id: stokvel._id,
                name: stokvel.name,
                description: stokvel.description,
                type: stokvel.type,
                monthlyContribution: stokvel.monthlyContribution
              }
            : null,
          invitedBy: inviter
            ? {
                firstName: inviter.profile.firstName,
                lastName: inviter.profile.lastName
              }
            : undefined,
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
      }),
      meta: { total: invites.length }
    };
  }

  async updateInvite(code: string, userId: string, dto: UpdateStokvelInviteDto): Promise<{ success: boolean; inviteStatus: string }> {
    const { newInviteStatus, termsAccepted, constitutionVersion } = dto;
    if (newInviteStatus !== StokvelInviteStatus.ACCEPTED && newInviteStatus !== StokvelInviteStatus.DECLINED) {
      throw new BadRequestException("Invite status must be accepted or declined");
    }

    const invite = await this.stokvelInviteModel.findOne({
      inviteCode: code.toUpperCase()
    });
    if (!invite) throw new NotFoundException("Invite not found");

    const user = await this.userModel.findById(userId);
    if (!user) throw new NotFoundException("User not found");
    if (user.profile?.email?.toLowerCase() !== invite.email?.toLowerCase()) {
      throw new ForbiddenException("This invite is linked to a different email address");
    }

    if (invite.inviteStatus === StokvelInviteStatus.DECLINED) throw new BadRequestException("This invite was declined");
    if (invite.inviteStatus === StokvelInviteStatus.ACCEPTED) throw new BadRequestException("This invite has already been accepted");

    if (newInviteStatus === StokvelInviteStatus.DECLINED) {
      const declinedInvite = await this.stokvelInviteModel.findOneAndUpdate(
        { _id: invite._id, inviteStatus: StokvelInviteStatus.PENDING },
        { $set: { userId, inviteStatus: newInviteStatus } },
        { new: true }
      );
      if (!declinedInvite) throw new ConflictException("This invite has already been resolved");
      return { success: true, inviteStatus: newInviteStatus };
    }

    if (!termsAccepted) {
      throw new BadRequestException("You must agree to the stokvel constitution before accepting this invite");
    }

    const policy = await this.stokvelPolicyModel
      .findOne({ stokvelId: invite.stokvelId, isActive: true })
      .sort({ version: -1 })
      .lean()
      .exec();
    if (!policy) {
      throw new ConflictException("This stokvel has no constitution yet. Contact a stokvel administrator.");
    }
    if (constitutionVersion !== policy.version) {
      throw new ConflictException("The constitution has changed. Review the current constitution before accepting.");
    }

    const role = invite.role ?? MemberRole.MEMBER;
    const stokvel = await this.stokvelRepository.findById(invite.stokvelId);
    if (!stokvel) throw new NotFoundException("Stokvel not found");

    const previousMembership = await this.stokvelMembershipsModel.findOne({ stokvelId: invite.stokvelId, userId }).lean();
    let addedAdminId = false;
    if (role === MemberRole.ADMINISTRATOR) {
      addedAdminId = await this.addStokvelAdminId(invite.stokvelId, userId);
    }

    try {
      await this.stokvelMembershipsModel.findOneAndUpdate(
        { stokvelId: invite.stokvelId, userId },
        {
          $setOnInsert: { joinedAt: new Date() },
          $set: {
            role,
            isActive: true,
            acceptedConstitutionVersion: policy.version,
            constitutionAcceptedAt: new Date()
          }
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );

      const acceptedInvite = await this.stokvelInviteModel.findOneAndUpdate(
        { _id: invite._id, inviteStatus: StokvelInviteStatus.PENDING },
        { $set: { userId, inviteStatus: newInviteStatus } },
        { new: true }
      );
      if (!acceptedInvite) throw new ConflictException("This invite has already been resolved");
    } catch (error) {
      if (previousMembership) {
        await this.stokvelMembershipsModel.updateOne(
          { stokvelId: invite.stokvelId, userId },
          {
            $set: {
              role: previousMembership.role,
              isActive: previousMembership.isActive,
              joinedAt: previousMembership.joinedAt,
              acceptedConstitutionVersion: previousMembership.acceptedConstitutionVersion,
              constitutionAcceptedAt: previousMembership.constitutionAcceptedAt
            }
          }
        );
      } else {
        await this.stokvelMembershipsModel.deleteOne({ stokvelId: invite.stokvelId, userId });
      }
      if (addedAdminId) {
        await this.stokvelModel.updateOne({ _id: invite.stokvelId }, { $pull: { adminIds: userId } });
      }
      throw error;
    }

    return { success: true, inviteStatus: newInviteStatus };
  }

  async makeUserAdmin(stokvelId: string, targetUserId: string, requesterId: string) {
    const stokvel = await this.stokvelRepository.findById(stokvelId);
    if (!stokvel) throw new NotFoundException("Stokvel not found");

    const requesterMembership = await this.stokvelMembershipsModel.findOne({
      stokvelId,
      userId: requesterId,
      isActive: true
    });
    if (!requesterMembership || requesterMembership.role !== MemberRole.ADMINISTRATOR) {
      throw new ForbiddenException("Only an active stokvel administrator can promote members");
    }

    const targetMembership = await this.stokvelMembershipsModel.findOne({
      stokvelId,
      userId: targetUserId,
      isActive: true
    });
    if (!targetMembership) throw new NotFoundException("Active stokvel member not found");

    const alreadyInAdminList = stokvel.adminIds?.includes(targetUserId) ?? false;
    const pendingAdminInvites = await this.stokvelInviteModel.countDocuments({
      stokvelId,
      role: MemberRole.ADMINISTRATOR,
      inviteStatus: StokvelInviteStatus.PENDING
    });
    if (!alreadyInAdminList && (stokvel.adminIds?.length ?? 0) + pendingAdminInvites >= 3) {
      throw new ConflictException("The stokvel has reached its administrator limit");
    }

    const addedAdminId = await this.addStokvelAdminId(stokvelId, targetUserId);
    try {
      const membershipUpdate = await this.stokvelMembershipsModel.updateOne(
        { stokvelId, userId: targetUserId, isActive: true },
        { $set: { role: MemberRole.ADMINISTRATOR } }
      );
      if (!membershipUpdate.matchedCount) throw new NotFoundException("Active stokvel member not found");
    } catch (error) {
      if (addedAdminId) {
        await this.stokvelModel.updateOne({ _id: stokvelId }, { $pull: { adminIds: targetUserId } });
      }
      throw error;
    }

    return { success: true, stokvelId, userId: targetUserId, role: MemberRole.ADMINISTRATOR };
  }

  private async addStokvelAdminId(stokvelId: string, userId: string): Promise<boolean> {
    const result = await this.stokvelModel.updateOne(
      {
        _id: stokvelId,
        adminIds: { $ne: userId },
        $expr: { $lt: [{ $size: { $ifNull: ["$adminIds", []] } }, 3] }
      },
      { $addToSet: { adminIds: userId } },
      { runValidators: true }
    );
    if (result.modifiedCount > 0) return true;

    const stokvel = await this.stokvelModel.findById(stokvelId).select("adminIds").lean();
    if (!stokvel) throw new NotFoundException("Stokvel not found");
    if (stokvel.adminIds?.includes(userId)) return false;
    throw new ConflictException("The stokvel has reached its administrator limit");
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
