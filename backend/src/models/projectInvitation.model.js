import mongoose from "mongoose";

const projectInvitationSchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true,
      immutable: true,
      index: true
    },

    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
      immutable: true
    },

    role: {
      type: String,
      enum: ["admin", "developer", "viewer"],
      required: true,
      immutable: true
    },

    invitedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true
    },

    tokenHash: {
      type: String,
      required: true,
      select: false
    },

    status: {
      type: String,
      enum: ["pending", "accepted", "expired", "revoked"],
      default: "pending",
      required: true
    },

    expiresAt: {
      type: Date,
      required: true
    },

    acceptedAt: {
      type: Date,
      default: null
    },

    acceptedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null
    },

    revokedAt: {
      type: Date,
      default: null
    },

    emailDeliveryStatus: {
      type: String,
      enum: ["not_configured", "sending", "sent", "failed"],
      default: "not_configured"
    }
  },
  { timestamps: true, optimisticConcurrency: true }
);

// Only one pending invitation can exist for an email in a project.
projectInvitationSchema.index(
  { projectId: 1, email: 1 },
  {
    unique: true,
    name: "one_pending_invitation_per_project_email",
    partialFilterExpression: { status: "pending" }
  }
);

projectInvitationSchema.index({ tokenHash: 1 }, { unique: true, name: "invitation_token_hash_unique" });
projectInvitationSchema.index({ projectId: 1, status: 1, createdAt: -1 }, { name: "project_invitation_status_createdAt" });

export const ProjectInvitation = mongoose.model("ProjectInvitation", projectInvitationSchema);
