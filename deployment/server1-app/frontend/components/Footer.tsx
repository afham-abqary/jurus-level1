export function Footer() {
  return (
    <footer className="footer">
      <div className="footer-inner">
        <div>
          <div className="brand">
            <span className="logo">✚</span>
            <span>HealthConnect<small>Community Healthcare</small></span>
          </div>
          <p>
            A secure digital platform by the National Community Healthcare
            Agency, helping citizens access appointments, health notices and
            medical assistance.
          </p>
        </div>
        <div>
          <h4>Services</h4>
          <a href="/notices">Health Notices</a>
          <a href="/appointments">Book Appointment</a>
          <a href="/assistance">Medical Assistance</a>
        </div>
        <div>
          <h4>Support</h4>
          <a href="#">Careline 1-800-CARE</a>
          <a href="#">Find a Clinic</a>
          <a href="#">Privacy &amp; PDPA</a>
        </div>
      </div>
      <div className="footer-bottom">
        © {new Date().getFullYear()} National Community Healthcare Agency · All data handled under PDPA 2010
      </div>
    </footer>
  );
}
