const express = require('express');
const router = express.Router();
const Location = require('../models/Location');
const { protect, authorize, READ_INVENTORY } = require('../middleware/auth');
const fail = require('../utils/fail');
const { sanitizeLocationPayload } = require('../utils/validation');

router.get('/', protect, authorize(...READ_INVENTORY), async (req, res) => {
  try {
    const locations = await Location.find()
      .sort({ building: 1, floor: 1, room: 1 })
      .populate('manager', 'name');
    res.json(locations);
  } catch (err) {
    fail(res, err);
  }
});

router.post('/', protect, authorize('admin', 'staff'), async (req, res) => {
  try {
    const { payload, error } = sanitizeLocationPayload(req.body);
    if (error) return res.status(400).json({ message: error });

    const newLocation = new Location(payload);
    await newLocation.save();
    res.status(201).json(newLocation);
  } catch (err) {
    if (err.code === 11000) return res.status(400).json({ message: 'This room already exists on this floor in this building.' });
    fail(res, err);
  }
});

router.put('/:id', protect, authorize('admin', 'staff'), async (req, res) => {
  try {
    const { payload, error } = sanitizeLocationPayload(req.body);
    if (error) return res.status(400).json({ message: error });

    const updated = await Location.findByIdAndUpdate(req.params.id, payload, { returnDocument: 'after', runValidators: true });
    if (!updated) return res.status(404).json({ message: 'Location not found' });
    res.json(updated);
  } catch (err) {
    if (err.code === 11000) return res.status(400).json({ message: 'This room already exists on this floor in this building.' });
    fail(res, err);
  }
});

router.delete('/:id', protect, authorize('admin'), async (req, res) => {
  try {
    await Location.findByIdAndDelete(req.params.id);
    res.json({ message: 'Location deleted successfully' });
  } catch (err) {
    fail(res, err);
  }
});

router.get('/hierarchy', protect, authorize(...READ_INVENTORY), async (req, res) => {
  try {
    const locations = await Location.find({}, { building: 1, floor: 1, room: 1 });
    const hierarchy = {};

    locations.forEach((loc) => {
      if (!hierarchy[loc.building]) hierarchy[loc.building] = {};
      if (!hierarchy[loc.building][loc.floor]) hierarchy[loc.building][loc.floor] = [];
      hierarchy[loc.building][loc.floor].push({ id: loc._id, room: loc.room });
    });

    res.json(hierarchy);
  } catch (err) {
    fail(res, err);
  }
});

module.exports = router;
