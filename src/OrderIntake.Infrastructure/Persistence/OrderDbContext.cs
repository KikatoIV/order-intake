using Microsoft.EntityFrameworkCore;
using OrderIntake.Domain.Orders;
using OrderIntake.Domain.Staffing;

namespace OrderIntake.Infrastructure.Persistence;

public sealed class OrderDbContext : DbContext
{
    public OrderDbContext(DbContextOptions<OrderDbContext> options)
        : base(options)
    {
    }

    public DbSet<Order> Orders => Set<Order>();
    public DbSet<Staff> Staff => Set<Staff>();
    public DbSet<OrderComment> Comments => Set<OrderComment>();

    public void EnsureReady()
    {
        Database.EnsureCreated();
        Database.ExecuteSqlRaw("PRAGMA journal_mode=WAL;");
        Database.ExecuteSqlRaw("PRAGMA busy_timeout=5000;");
        Database.ExecuteSqlRaw("""
            CREATE UNIQUE INDEX IF NOT EXISTS IX_Orders_CustomerId_ExternalRef
            ON Orders (CustomerId, ExternalRef);
            """);
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        var staff = modelBuilder.Entity<Staff>();
        staff.ToTable("Staff");
        staff.HasKey(person => person.Id);
        staff.Property(person => person.Id).ValueGeneratedNever();
        staff.Property(person => person.Name).HasMaxLength(200).IsRequired();
        staff.Property(person => person.Email).HasMaxLength(320).IsRequired();
        staff.HasData(
            new Staff(StaffIds.Ada, "Ada Okonkwo", "ada.okonkwo@northwind.example"),
            new Staff(StaffIds.Grace, "Grace Mensah", "grace.mensah@northwind.example"),
            new Staff(StaffIds.Linus, "Linus Berg", "linus.berg@northwind.example"));

        var order = modelBuilder.Entity<Order>();
        order.ToTable("Orders");
        order.HasKey(item => item.Id);
        order.Property(item => item.Id).ValueGeneratedNever();
        order.Property(item => item.ExternalRef).HasMaxLength(64).IsRequired();
        order.Property(item => item.Currency).HasMaxLength(3).IsRequired();
        order.Property(item => item.Notes).HasMaxLength(1000);
        order.Property(item => item.RequestFingerprint).HasMaxLength(64).IsRequired();
        order.Property(item => item.Status).HasConversion<string>().HasMaxLength(32).IsRequired();
        order.Property(item => item.Subtotal).IsRequired();
        order.Property(item => item.Total).IsRequired();
        order.Property(item => item.CreatedByStaffId).IsRequired();
        order.Property(item => item.CreatedAt).HasConversion(UtcDateTimeConversions.DateTimeToText).IsRequired();
        order.Property(item => item.UpdatedAt).HasConversion(UtcDateTimeConversions.DateTimeToText).IsRequired();
        order.Property(item => item.Version).IsConcurrencyToken();
        order.HasOne<Staff>()
            .WithMany()
            .HasForeignKey(item => item.CreatedByStaffId)
            .OnDelete(DeleteBehavior.Restrict);

        order.OwnsOne(item => item.Customer, customer =>
        {
            customer.Property(value => value.Id).HasColumnName("CustomerId").HasMaxLength(64).IsRequired();
            customer.Property(value => value.Email).HasColumnName("CustomerEmail").HasMaxLength(320).IsRequired();
            customer.Property(value => value.Name).HasColumnName("CustomerName").HasMaxLength(200).IsRequired();
        });

        order.HasMany(item => item.Lines)
            .WithOne()
            .HasForeignKey("OrderId")
            .OnDelete(DeleteBehavior.Cascade);
        order.Navigation(item => item.Lines)
            .HasField("_lines")
            .UsePropertyAccessMode(PropertyAccessMode.Field);

        order.HasMany(item => item.UpdateRequests)
            .WithOne()
            .HasForeignKey("OrderId")
            .OnDelete(DeleteBehavior.Cascade);
        order.Navigation(item => item.UpdateRequests)
            .HasField("_updateRequests")
            .UsePropertyAccessMode(PropertyAccessMode.Field);

        order.HasMany(item => item.Fingerprints)
            .WithOne()
            .HasForeignKey("OrderId")
            .OnDelete(DeleteBehavior.Cascade);
        order.Navigation(item => item.Fingerprints)
            .HasField("_fingerprints")
            .UsePropertyAccessMode(PropertyAccessMode.Field);

        var line = modelBuilder.Entity<OrderLine>();
        line.ToTable("OrderLines");
        line.HasKey(item => item.Id);
        line.Property(item => item.Id).ValueGeneratedNever();
        line.Property<Guid>("OrderId");
        line.Property(item => item.Sku).HasMaxLength(64).IsRequired();
        line.Property(item => item.Name).HasMaxLength(200).IsRequired();
        line.Property(item => item.Quantity).IsRequired();
        line.Property(item => item.UnitPrice).IsRequired();
        line.Property(item => item.LineTotal).IsRequired();

        var fingerprint = modelBuilder.Entity<RecordedFingerprint>();
        fingerprint.ToTable("OrderFingerprints");
        fingerprint.Property<Guid>("OrderId");
        fingerprint.HasKey("OrderId", nameof(RecordedFingerprint.Value));
        fingerprint.Property(item => item.Value).HasMaxLength(64).IsRequired();

        var request = modelBuilder.Entity<UpdateRequest>();
        request.ToTable("UpdateRequests");
        request.HasKey(item => item.Id);
        request.Property(item => item.Id).ValueGeneratedNever();
        request.Property<Guid>("OrderId");
        request.Property(item => item.CustomerId).HasMaxLength(64).IsRequired();
        request.Property(item => item.CustomerEmail).HasMaxLength(320).IsRequired();
        request.Property(item => item.CustomerName).HasMaxLength(200).IsRequired();
        request.Property(item => item.Currency).HasMaxLength(3).IsRequired();
        request.Property(item => item.Notes).HasMaxLength(1000);
        request.Property(item => item.ProposedFingerprint).HasMaxLength(64).IsRequired();
        request.Property(item => item.Comment).HasMaxLength(1000);
        request.Property(item => item.DecisionComment).HasMaxLength(1000);
        request.Property(item => item.Status).HasConversion<string>().HasMaxLength(32).IsRequired();
        request.Property(item => item.CreatedAt).HasConversion(UtcDateTimeConversions.DateTimeToText).IsRequired();
        request.Property(item => item.DecidedAt).HasConversion(UtcDateTimeConversions.NullableDateTimeToText);
        request.HasMany(item => item.Lines)
            .WithOne()
            .HasForeignKey("UpdateRequestId")
            .OnDelete(DeleteBehavior.Cascade);
        request.Navigation(item => item.Lines)
            .HasField("_lines")
            .UsePropertyAccessMode(PropertyAccessMode.Field);

        var proposed = modelBuilder.Entity<ProposedLine>();
        proposed.ToTable("UpdateRequestLines");
        proposed.Property<Guid>("UpdateRequestId");
        proposed.HasKey("UpdateRequestId", nameof(ProposedLine.Position));
        proposed.Property(item => item.Position).ValueGeneratedNever();
        proposed.Property(item => item.Sku).HasMaxLength(64).IsRequired();
        proposed.Property(item => item.Name).HasMaxLength(200).IsRequired();
        proposed.Property(item => item.Quantity).IsRequired();
        proposed.Property(item => item.UnitPrice).IsRequired();
        proposed.Property(item => item.LineTotal).IsRequired();

        var comment = modelBuilder.Entity<OrderComment>();
        comment.ToTable("OrderComments");
        comment.HasKey(item => item.Id);
        comment.Property(item => item.Id).ValueGeneratedNever();
        comment.Property(item => item.OrderId).IsRequired();
        comment.Property(item => item.AuthorStaffId).IsRequired();
        comment.Property(item => item.Body).HasMaxLength(2000).IsRequired();
        comment.Property(item => item.CreatedAt).HasConversion(UtcDateTimeConversions.DateTimeToText).IsRequired();
        comment.HasOne<Order>()
            .WithMany()
            .HasForeignKey(item => item.OrderId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}
