const { Schema, model } = require('mongoose');
module.exports = model('AnalyticsCursor', new Schema({ _id: String, after: Schema.Types.ObjectId, updatedAt: Date }, { versionKey: false }));
