# EZKEY Spring Boot backend.
# Build:  docker build -t ezkey-backend ./backend
# Run:    docker run -p 8080:8080 --env-file <production env file> -v ezkey-uploads:/data/uploads ezkey-backend
#
# Configuration comes only from environment variables (see .env.example); no env file is
# baked into the image. Listing images are written to SELLER_UPLOAD_DIR, so mount a
# persistent volume there or uploaded images are lost on every redeploy.

FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /src
COPY pom.xml .
RUN mvn -q -B dependency:go-offline
COPY src ./src
RUN mvn -q -B -DskipTests package && cp target/*.jar /app.jar

FROM eclipse-temurin:17-jre
RUN useradd --system --uid 10001 ezkey && mkdir -p /data/uploads && chown ezkey /data/uploads
COPY --from=build /app.jar /app/app.jar
USER ezkey
ENV SELLER_UPLOAD_DIR=/data/uploads \
    BACKEND_COOKIE_SECURE=true \
    JAVA_OPTS="-Xmx512m"
EXPOSE 8080
# Most hosts pass the port in PORT; fall back to 8080.
CMD ["sh", "-c", "exec java $JAVA_OPTS -Dserver.port=${PORT:-8080} -jar /app/app.jar"]
