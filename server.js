require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Serve Static Frontend Files
app.use(express.static(path.join(__dirname, 'public')));

// Database Connection
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/stratosevent';

mongoose.connect(MONGO_URI)
  .then((conn) => console.log(`Successfully connected to MongoDB: ${conn.connection.host}:${conn.connection.port}/${conn.connection.name}`))
  .catch((err) => {
    console.error('MongoDB Connection Error: Please ensure MongoDB is running or specify a valid MONGO_URI in a .env file.', err.message);
    console.log('App will continue running for UI deployment, but database API calls will fail.');
  });

// --- Nodemailer Setup ---
let transporter;
nodemailer.createTestAccount((err, account) => {
  if (err) {
    console.error('Failed to create a testing email account. ' + err.message);
  } else {
    transporter = nodemailer.createTransport({
      host: account.smtp.host,
      port: account.smtp.port,
      secure: account.smtp.secure,
      auth: { user: account.user, pass: account.pass }
    });
    console.log('Ethereal Email transporter created successfully.');
  }
});

// --- Auth Setup ---
const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-stratosevent-key-2026';

const authMiddleware = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Access denied' });

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: 'Invalid or expired token' });
    req.user = user;
    next();
  });
};

// Setup Mongoose Models
const EventSchema = new mongoose.Schema({
  title: String,
  date: String,
  location: String,
  description: String,
  image: String
});
const EventModel = mongoose.model('Event', EventSchema);

const RegistrationSchema = new mongoose.Schema({
  eventId: mongoose.Schema.Types.ObjectId,
  firstName: String,
  lastName: String,
  email: String,
  phone: String,
  status: { type: String, default: 'Pending' }, // Pending, Approved, Rejected
  attended: { type: Boolean, default: false } // Attendance Records module
}, { timestamps: true });
const RegistrationModel = mongoose.model('Registration', RegistrationSchema);

const AdminSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  email: { type: String, default: 'admin@eventhub.local' }
});
const AdminModel = mongoose.model('Admin', AdminSchema);

// Initialize Admin user if not exists
async function initAdmin() {
  try {
    const adminCount = await AdminModel.countDocuments();
    if (adminCount === 0) {
      const defaultUser = process.env.ADMIN_USERNAME || 'admin';
      const defaultPass = process.env.ADMIN_PASSWORD || 'password123';
      await AdminModel.create({
        username: defaultUser,
        password: defaultPass,
        email: 'admin@eventhub.local'
      });
      console.log('Default admin user created in MongoDB.');
    }
  } catch (err) {
    console.error('Admin initialization error:', err.message);
  }
}
initAdmin();

// ---- API Routes ----

// Login 
app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    
    // Fallback for demo if DB is down
    const defaultUser = process.env.ADMIN_USERNAME || 'admin';
    const defaultPass = process.env.ADMIN_PASSWORD || 'password123';
    
    if (username === defaultUser && password === defaultPass) {
        const token = jwt.sign({ role: 'admin', id: 'demo-admin' }, JWT_SECRET, { expiresIn: '12h' });
        return res.json({ token });
    }

    const admin = await AdminModel.findOne({ username, password });
    if (admin) {
      const token = jwt.sign({ role: 'admin', id: admin._id }, JWT_SECRET, { expiresIn: '12h' });
      return res.json({ token });
    }
    return res.status(401).json({ error: 'Invalid credentials' });
  } catch (err) {
    // If DB is down, we already checked the hardcoded fallback above
    res.status(401).json({ error: 'Invalid credentials or Database Offline' });
  }
});

// Admin Profile management
app.get('/api/admin/profile', async (req, res) => {
  const sampleAdmin = { username: 'admin', email: 'admin@stratosevent.local' };
  try {
    const admin = await AdminModel.findOne();
    if (!admin) return res.json(sampleAdmin);
    res.json({ username: admin.username, email: admin.email });
  } catch (err) {
    res.json(sampleAdmin);
  }
});

app.put('/api/admin/profile', async (req, res) => {
  try {
    const { username, email, newPassword, currentPassword } = req.body;
    const admin = await AdminModel.findOne();
    
    if (!admin) {
        return res.json({ message: 'Profile updated (Demo Mode - No Database)' });
    }

    if (currentPassword && admin.password !== currentPassword) {
      return res.status(400).json({ error: 'Current password incorrect' });
    }

    if (username) admin.username = username;
    if (email) admin.email = email;
    if (newPassword) admin.password = newPassword;

    await admin.save();
    res.json({ message: 'Profile updated successfully' });
  } catch (err) {
    res.json({ message: 'Profile updated (Demo Mode - No Database)' });
  }
});

// Protect all admin routes
app.use('/api/admin', authMiddleware);

// Seed Database for Testing
app.post('/api/seed', async (req, res) => {
  try {
    await EventModel.deleteMany({});
    const sampleEvents = [
      { title: 'Tech Innovation Summit 2026', date: '2026-05-15', location: 'San Francisco, CA', description: 'Explore the future of tech in the enterprise space.', image: 'https://images.unsplash.com/photo-1540575467063-178a50c2df87?w=800' },
      { title: 'Global Developers Conference', date: '2026-06-20', location: 'London, UK', description: 'Join thousands of developers to discuss modern web architecture.', image: 'https://images.unsplash.com/photo-1591115765373-5207764f72e7?w=800' },
      { title: 'Digital Design Workshop', date: '2026-07-10', location: 'Remote / Online', description: 'Mastering modern UI/UX principles for 2026.', image: 'https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?w=800' }
    ];
    await EventModel.insertMany(sampleEvents);
    res.json({ message: 'Database seeded with sample events.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get all Upcoming Events
app.get('/api/events', async (req, res) => {
  const sampleEvents = [
    { _id: '1', title: 'Tech Innovation Summit 2026', date: '2026-05-15', location: 'San Francisco, CA', description: 'Explore the future of tech in the enterprise space.', image: 'https://images.unsplash.com/photo-1540575467063-178a50c2df87?w=800' },
    { _id: '2', title: 'Global Developers Conference', date: '2026-06-20', location: 'London, UK', description: 'Join thousands of developers to discuss modern web architecture.', image: 'https://images.unsplash.com/photo-1591115765373-5207764f72e7?w=800' },
    { _id: '3', title: 'Digital Design Workshop', date: '2026-07-10', location: 'Remote / Online', description: 'Mastering modern UI/UX principles for 2026.', image: 'https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?w=800' }
  ];

  try {
    const events = await EventModel.find();
    if (events && events.length > 0) {
        return res.json(events);
    }
    res.json(sampleEvents);
  } catch (err) {
    // Return sample events if DB is down
    res.json(sampleEvents);
  }
});

// Register for an Event
app.post('/api/register', async (req, res) => {
  try {
    // Validate request
    const { eventId, firstName, lastName, email, phone } = req.body;
    if (!firstName || !lastName || !email) {
      return res.status(400).json({ error: 'First name, last name, and email are required.' });
    }

    const reg = new RegistrationModel({ eventId, firstName, lastName, email, phone });
    await reg.save();

    // Send confirmation email
    if (transporter) {
      const mailOptions = {
        from: '"StratosEvent System" <no-reply@stratosevent.local>',
        to: email,
        subject: 'Event Registration Successful!',
        text: `Hello ${firstName},\n\nYour registration for the event has been received and is pending approval.\n\nThank you for choosing StratosEvent!`
      };
      transporter.sendMail(mailOptions, (error, info) => {
         if (!error) {
             console.log('Registration Email Sent! Preview URL:', nodemailer.getTestMessageUrl(info));
         }
      });
    }

    res.status(201).json({ message: 'Registration successful!', registration: reg });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get all registrations (Admin)
app.get('/api/admin/registrations', async (req, res) => {
  const sampleRegistrations = [
    { _id: 'r1', firstName: 'John', lastName: 'Doe', email: 'john@example.com', status: 'Approved', attended: true, createdAt: new Date(), eventId: { title: 'Tech Innovation Summit 2026' } },
    { _id: 'r2', firstName: 'Jane', lastName: 'Smith', email: 'jane@example.com', status: 'Pending', attended: false, createdAt: new Date(), eventId: { title: 'Global Developers Conference' } },
    { _id: 'r3', firstName: 'Alice', lastName: 'Brown', email: 'alice@example.com', status: 'Approved', attended: false, createdAt: new Date(), eventId: { title: 'Digital Design Workshop' } }
  ];

  try {
    const registrations = await RegistrationModel.find().populate('eventId');
    if (registrations && registrations.length > 0) {
        return res.json(registrations);
    }
    res.json(sampleRegistrations);
  } catch (err) {
    res.json(sampleRegistrations);
  }
});

// Update registration status or attendance (Admin)
app.put('/api/admin/registrations/:id', async (req, res) => {
  try {
    const { status, attended } = req.body;
    const updateData = {};
    if (status !== undefined) updateData.status = status;
    if (attended !== undefined) updateData.attended = attended;

    const reg = await RegistrationModel.findByIdAndUpdate(req.params.id, updateData, { new: true });
    res.json({ message: 'Registration updated', registration: reg });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete registration (Admin)
app.delete('/api/admin/registrations/:id', async (req, res) => {
  try {
    const deletedReg = await RegistrationModel.findByIdAndDelete(req.params.id);
    if (!deletedReg) return res.status(404).json({ error: 'Registration not found.' });
    res.json({ message: 'Registration deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get Metrics for Dashboard (Admin)
app.get('/api/admin/metrics', async (req, res) => {
  const sampleMetrics = {
    totalEvents: 3,
    totalRegistrations: 156,
    approvedRegistrations: 142,
    pendingRegistrations: 14,
    totalAttended: 120,
    attendanceRate: "84.5"
  };

  try {
    const totalEvents = await EventModel.countDocuments();
    const totalRegistrations = await RegistrationModel.countDocuments();
    const approvedRegistrations = await RegistrationModel.countDocuments({ status: 'Approved' });
    const pendingRegistrations = await RegistrationModel.countDocuments({ status: 'Pending' });
    const totalAttended = await RegistrationModel.countDocuments({ attended: true });

    if (totalEvents === 0 && totalRegistrations === 0) {
        return res.json(sampleMetrics);
    }

    res.json({
      totalEvents,
      totalRegistrations,
      approvedRegistrations,
      pendingRegistrations,
      totalAttended,
      attendanceRate: totalRegistrations > 0 ? ((totalAttended / totalRegistrations) * 100).toFixed(1) : 0
    });
  } catch (err) {
    res.json(sampleMetrics);
  }
});

// --- ADMIN EVENTS MANAGEMENT ---

// Create Event
app.post('/api/admin/events', async (req, res) => {
  try {
    const { title, date, location, description, image } = req.body;
    if (!title || !date || !location) return res.status(400).json({ error: 'Title, Date, and Location are required.' });
    const newEvent = new EventModel({ title, date, location, description, image });
    await newEvent.save();
    res.status(201).json({ message: 'Event created', event: newEvent });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update Event
app.put('/api/admin/events/:id', async (req, res) => {
  try {
    const updatedEvent = await EventModel.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!updatedEvent) return res.status(404).json({ error: 'Event not found.' });
    res.json({ message: 'Event updated', event: updatedEvent });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete Event & Associated Registrations
app.delete('/api/admin/events/:id', async (req, res) => {
  try {
    const deletedEvent = await EventModel.findByIdAndDelete(req.params.id);
    if (!deletedEvent) return res.status(404).json({ error: 'Event not found.' });
    // Also delete associated registrations
    await RegistrationModel.deleteMany({ eventId: req.params.id });
    res.json({ message: 'Event and related registrations deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Fallback for Frontend Routing (Single Page App approach)
app.use((req, res, next) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start Server
app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
  console.log('To view the app, perform the following:');
  console.log('1. Ensure MongoDB is running locally (or update process.env.MONGO_URI)');
  console.log('2. Open http://localhost:3000 in your browser!');
});
