"""
HTTPS certificates for the school network.

On first start a private certificate authority (CA) and a server certificate are
created in secrets/tls/. Trust `ca.crt` once on each computer and the browser
warning disappears (see README). The CA is restricted by name constraints to
this computer and private network addresses.

    python certs.py     create / renew and print the paths
"""

import ipaddress
import os
import socket
from datetime import datetime, timedelta, timezone
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

from config import settings

_PRIVATE_NETWORKS = ["127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "::1/128"]


def _addresses() -> tuple[list[str], list[ipaddress._BaseAddress]]:
    host = socket.gethostname().lower()
    names = ["localhost"] + ([host] if host and host.isascii() else [])
    addresses = {ipaddress.ip_address("127.0.0.1"), ipaddress.ip_address("::1")}
    # A container only sees its own network, so the deploy script passes the host's name and address.
    for extra in filter(
        None, (item.strip().lower() for item in os.environ.get("SPT_CERT_HOSTS", "").split(","))
    ):
        try:
            addresses.add(ipaddress.ip_address(extra))
        except ValueError:
            names.append(extra)
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            address = ipaddress.ip_address(info[4][0])
            if address.is_private:
                addresses.add(address)
    except OSError:
        pass
    # The CA may only sign private addresses. Anything else (some VPN adapters) would
    # make the whole certificate invalid, so leave it out.
    networks = [ipaddress.ip_network(n) for n in _PRIVATE_NETWORKS]
    return names, sorted((a for a in addresses if any(a in n for n in networks)), key=str)


def _write(path: Path, data: bytes, private: bool = False) -> None:
    path.write_bytes(data)
    if private:
        os.chmod(path, 0o600)


def _key_bytes(key) -> bytes:
    return key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    )


def _name(common_name: str) -> x509.Name:
    return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, common_name)])


def _build(subject, issuer, public_key, days: int) -> x509.CertificateBuilder:
    now = datetime.now(timezone.utc)
    return (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(public_key)
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(days=1))
        .not_valid_after(now + timedelta(days=days))
    )


def _usage(**enabled) -> x509.KeyUsage:
    flags = dict.fromkeys(
        [
            "digital_signature",
            "content_commitment",
            "key_encipherment",
            "data_encipherment",
            "key_agreement",
            "key_cert_sign",
            "crl_sign",
            "encipher_only",
            "decipher_only",
        ],
        False,
    )
    return x509.KeyUsage(**{**flags, **enabled})


def _load_or_create_ca(folder: Path, names: list[str]):
    cert_path, key_path = folder / "ca.crt", folder / "ca.key"
    if cert_path.exists() and key_path.exists():
        return (
            x509.load_pem_x509_certificate(cert_path.read_bytes()),
            serialization.load_pem_private_key(key_path.read_bytes(), None),
        )
    key = ec.generate_private_key(ec.SECP256R1())
    name = _name("School Fee Tracker local CA")
    permitted = [x509.DNSName(n) for n in names] + [
        x509.IPAddress(ipaddress.ip_network(n)) for n in _PRIVATE_NETWORKS
    ]
    cert = (
        _build(name, name, key.public_key(), 3650)
        .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
        .add_extension(_usage(key_cert_sign=True, crl_sign=True), critical=True)
        .add_extension(x509.NameConstraints(permitted, None), critical=True)
        .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
        .sign(key, hashes.SHA256())
    )
    _write(key_path, _key_bytes(key), private=True)
    _write(cert_path, cert.public_bytes(serialization.Encoding.PEM))
    return cert, key


def _still_valid(cert_path: Path, names, addresses) -> bool:
    if not cert_path.exists():
        return False
    cert = x509.load_pem_x509_certificate(cert_path.read_bytes())
    covered = set(
        cert.extensions.get_extension_for_class(x509.SubjectAlternativeName).value.get_values_for_type(
            x509.IPAddress
        )
    )
    covered_names = set(
        cert.extensions.get_extension_for_class(x509.SubjectAlternativeName).value.get_values_for_type(
            x509.DNSName
        )
    )
    wanted = set(os.environ.get("SPT_CERT_HOSTS", "").lower().split(","))
    if not (set(names) & wanted) <= covered_names:
        return False
    fresh = cert.not_valid_after_utc - datetime.now(timezone.utc) > timedelta(days=30)
    return fresh and set(addresses) <= covered


def ensure_certificates() -> tuple[str, str]:
    """Returns (certificate file, key file), creating or renewing them when needed."""
    if settings.TLS_CERT and settings.TLS_KEY:
        return settings.TLS_CERT, settings.TLS_KEY
    folder = settings.SECRETS_DIR / "tls"
    folder.mkdir(parents=True, exist_ok=True)
    cert_path, key_path = folder / "server.crt", folder / "server.key"
    names, addresses = _addresses()
    if not (key_path.exists() and _still_valid(cert_path, names, addresses)):
        ca_cert, ca_key = _load_or_create_ca(folder, names)
        allowed = ca_cert.extensions.get_extension_for_class(x509.NameConstraints).value.permitted_subtrees
        allowed_names = {entry.value for entry in allowed if isinstance(entry, x509.DNSName)}
        key = ec.generate_private_key(ec.SECP256R1())
        alternative = [x509.DNSName(n) for n in names if n in allowed_names] + [
            x509.IPAddress(a) for a in addresses
        ]
        cert = (
            _build(_name("localhost"), ca_cert.subject, key.public_key(), 397)
            .add_extension(x509.SubjectAlternativeName(alternative), critical=False)
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
            .add_extension(_usage(digital_signature=True), critical=True)
            .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
            .add_extension(
                x509.AuthorityKeyIdentifier.from_issuer_public_key(ca_key.public_key()), critical=False
            )
            .sign(ca_key, hashes.SHA256())
        )
        _write(key_path, _key_bytes(key), private=True)
        _write(cert_path, cert.public_bytes(serialization.Encoding.PEM))
    return str(cert_path), str(key_path)


if __name__ == "__main__":
    cert, key = ensure_certificates()
    print(f"Certificate: {cert}\nKey:         {key}")
