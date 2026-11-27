const mongoose = require('mongoose');
// Remembers when scheduled work last ran so restarts / multiple triggers never double-send.
const jobRunSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true },
  lastRunAt: Date,
  lastDate: String // YYYY-MM-DD for once-a-day jobs
});
module.exports = mongoose.model('JobRun', jobRunSchema);
