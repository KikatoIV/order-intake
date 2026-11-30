FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY global.json ./
COPY src/OrderIntake.Domain/OrderIntake.Domain.csproj src/OrderIntake.Domain/
COPY src/OrderIntake.Application/OrderIntake.Application.csproj src/OrderIntake.Application/
COPY src/OrderIntake.Infrastructure/OrderIntake.Infrastructure.csproj src/OrderIntake.Infrastructure/
COPY src/OrderIntake.Api/OrderIntake.Api.csproj src/OrderIntake.Api/
RUN dotnet restore src/OrderIntake.Api/OrderIntake.Api.csproj
COPY src/ src/
RUN dotnet publish src/OrderIntake.Api/OrderIntake.Api.csproj -c Release -o /app/publish --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:8.0
WORKDIR /app
COPY --from=build /app/publish .
USER root
RUN mkdir -p /data && chown app:app /data
USER app
ENV ASPNETCORE_HTTP_PORTS=5000
ENV ASPNETCORE_URLS=http://+:5000
ENV ASPNETCORE_ENVIRONMENT=Development
ENV ConnectionStrings__Orders="Data Source=/data/orders.db;Default Timeout=5"
EXPOSE 5000
ENTRYPOINT ["dotnet", "OrderIntake.Api.dll"]
