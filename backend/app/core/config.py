from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "OpenGRC API"
    database_url: str = "postgresql+psycopg://opengrc:opengrc_dev_password@localhost:5432/opengrc"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
