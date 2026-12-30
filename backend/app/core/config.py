from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "Khula Control Point API"
    database_url: str = "postgresql+psycopg://opengrc:opengrc_dev_password@localhost:5432/opengrc"
    initial_admin_email: str = ""
    initial_admin_password: str = ""
    session_ttl_hours: int = 12
    cookie_secure: bool = False
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_sender: str = ""
    smtp_starttls: bool = True
    smtp_timeout_seconds: int = 15
    onlyoffice_public_url: str = "http://localhost:8082"
    onlyoffice_jwt_secret: str = "opengrc-local-onlyoffice-secret-change-me"
    app_public_url: str = "http://backend:8000"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
