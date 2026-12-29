# Security

Report vulnerabilities through the private vulnerability reporting of the source repository. Include the version and steps to reproduce. Leave out real conversations and credentials.

The latest release is supported.

- The plugin starts an installed browser on the Paseo host with a temporary profile and writes files with the rights of the daemon.
- Raw HTML in messages is escaped before the browser renders the document.
- Images referenced by a web address are loaded from that address while rendering, unless images are turned off.
- Exported files are not encrypted.
