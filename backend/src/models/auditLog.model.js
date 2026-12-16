import mongoose from "mongoose";

const auditLogSchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true,
      index: true
    },

    flagId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FeatureFlag",
      default: null
    },

    entityType: {
      type: String,
      enum: ["feature_flag", "project", "project_member", "client_key", "approval_request", "project_invitation"],
      default: "feature_flag",
      required: true
    },

    entityId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true
    },

    action: {
      type: String,
      enum: [
        "CREATE_FLAG",
        "DELETE_FLAG",
        "UPDATE_TARGETING",
        "ROLLBACK",
        "UPDATE_SETTINGS",
        "TOGGLE_FLAG",
        "COPY_TO_ENVIRONMENT",
        "APPROVAL_REQUESTED",
        "APPROVAL_APPROVED",
        "APPROVAL_REJECTED",
        "APPROVAL_FAILED",
        "ADD_PROJECT_MEMBER",
        "REMOVE_PROJECT_MEMBER",
        "UPDATE_PROJECT",
        "CREATE_PROJECT",
        "ARCHIVE_PROJECT",
        "ROTATE_CLIENT_KEY",
        "CREATE_INVITATION",
        "RESEND_INVITATION",
        "REVOKE_INVITATION",
        "EXPIRE_INVITATION",
        "ACCEPT_INVITATION",
        "INVITATION_EMAIL_ATTEMPTED",
        "INVITATION_EMAIL_SENT",
        "INVITATION_EMAIL_FAILED",
        "INVITATION_LINK_CREATED"
      ],
      required: true
    },

    changedBy: {
      type: String,
      required: true,
      maxlength: 128
    },

    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null
    },

    actorType: {
      type: String,
      enum: ["user", "system", "legacy"],
      required: true
    },

    actorRole: {
      type: String,
      enum: ["owner", "admin", "developer", "viewer", "invited", "system", "unknown"],
      required: true
    },

    requestId: {
      type: String,
      default: null,
      maxlength: 80
    },

    before: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },

    after: {
      type: mongoose.Schema.Types.Mixed,
      required: true
    }
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
    strict: "throw"
  }
);

auditLogSchema.index({ projectId: 1, flagId: 1, createdAt: -1 }, { name: "project_flag_createdAt" });
auditLogSchema.index({ projectId: 1, createdAt: -1, _id: -1 }, { name: "project_createdAt_id" });
auditLogSchema.index({ projectId: 1, entityType: 1, createdAt: -1, _id: -1 }, { name: "project_entityType_createdAt_id" });
auditLogSchema.index({ projectId: 1, entityType: 1, entityId: 1, createdAt: -1 }, { name: "project_entity_createdAt" });


const preventAuditLogChanges = function () {
  throw new Error("Audit logs are append-only; updates and deletions are forbidden");
};

auditLogSchema.pre("save", function () {
  if (!this.isNew) preventAuditLogChanges();
});
auditLogSchema.pre("deleteOne", { document: true, query: false }, preventAuditLogChanges);
auditLogSchema.pre("updateOne", preventAuditLogChanges);
auditLogSchema.pre("updateMany", preventAuditLogChanges);
auditLogSchema.pre("findOneAndUpdate", preventAuditLogChanges);
auditLogSchema.pre("replaceOne", preventAuditLogChanges);
auditLogSchema.pre("findOneAndReplace", preventAuditLogChanges);
auditLogSchema.pre("deleteOne", preventAuditLogChanges);
auditLogSchema.pre("deleteMany", preventAuditLogChanges);
auditLogSchema.pre("findOneAndDelete", preventAuditLogChanges);
auditLogSchema.pre("bulkWrite", preventAuditLogChanges);

export const AuditLog = mongoose.model("AuditLog", auditLogSchema);
