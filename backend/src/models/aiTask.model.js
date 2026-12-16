
import mongoose from "mongoose";

const aiTaskSchema = new mongoose.Schema(
    {
        projectId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Project",
            required: true,
            immutable: true,
            index: true
        },

        requestedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            immutable: true
        },

        action: {
            type: String,
            enum: ["CREATE_FLAG","UPDATE_FLAG_SETTINGS"],
            required: true,
            immutable: true
        },

        payload: {
            type: mongoose.Schema.Types.Mixed,
            required: true,
            immutable: true
        },

        status: {
            type: String,
            enum: [
                "pending",
                "processing",
                "confirmed",
                "rejected",
                "expired",
                "failed"
            ],
            default: "pending",
            required: true
        },

        expiresAt: {
            type: Date,
            required: true
        },

        confirmedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        confirmedAt: {
            type: Date,
            default: null
        },

        processingAt: {
            type: Date,
            default: null
        },

        failureReason: {
            type: String,
            default: "",
            maxlength: 500
        }
    },
    {
        timestamps: true,
        optimisticConcurrency: true,
        strict: "throw"
    }
);

aiTaskSchema.index(
    { projectId: 1, status: 1, createdAt: -1 },
    { name: "project_ai_task_status_createdAt" }
);

export const AITask = mongoose.model("AITask", aiTaskSchema);
